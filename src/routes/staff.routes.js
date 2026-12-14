
import { Router } from 'express';

import { supabaseAdmin } from '../config/supabase.js';
import { authenticateUser } from '../middleware/auth.middleware.js';

import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const router = Router();

router.post(
  '/:hospitalId/invitations',
  authenticateUser,
  async (req, res) => {
    try {
      if (!supabaseAdmin) {
        return res.status(500).json({
          success: false,
          message: 'Server database configuration is incomplete',
        });
      }

      const { hospitalId } = req.params;
      const { branchId, email, role } = req.body ?? {};

      if (
        typeof email !== 'string' ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ) {
        return res.status(400).json({
          success: false,
          message: 'A valid email address is required',
        });
      }

      if (!['doctor', 'lab_technician'].includes(role)) {
        return res.status(400).json({
          success: false,
          message: 'Role must be doctor or lab_technician',
        });
      }

      if (
        branchId !== undefined &&
        (typeof branchId !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchId))
      ) {
        return res.status(400).json({
          success: false,
          message: 'branchId must be a valid UUID',
        });
      }

      const { data: profile, error: profileError } =
        await supabaseAdmin
          .from('users')
          .select('id, account_status')
          .eq('id', req.user.id)
          .maybeSingle();

      if (profileError) {
        console.error('Staff profile check failed:', profileError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify application profile',
        });
      }

      if (!profile || profile.account_status !== 'active') {
        return res.status(403).json({
          success: false,
          message: 'An active application profile is required',
        });
      }

      const { data: membership, error: membershipError } =
        await supabaseAdmin
          .from('staff_memberships')
          .select('id')
          .eq('user_id', req.user.id)
          .eq('hospital_id', hospitalId)
          .eq('membership_role', 'hospital_admin')
          .eq('membership_status', 'active')
          .is('branch_id', null)
          .limit(1)
          .maybeSingle();

      if (membershipError) {
        console.error('Staff authorization failed:', membershipError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital administrator access',
        });
      }

      if (!membership) {
        return res.status(403).json({
          success: false,
          message: 'Active hospital administrator membership is required',
        });
      }

      const { data: hospital, error: hospitalError } =
        await supabaseAdmin
          .from('hospitals')
          .select('id, verification_status')
          .eq('id', hospitalId)
          .maybeSingle();

      if (hospitalError) {
        console.error('Hospital lookup failed:', hospitalError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital',
        });
      }

      if (!hospital) {
        return res.status(404).json({
          success: false,
          message: 'Hospital not found',
        });
      }

      if (hospital.verification_status !== 'verified') {
        return res.status(409).json({
          success: false,
          message: 'Hospital must be verified before inviting staff',
        });
      }

      if (branchId) {
        const { data: branch, error: branchError } =
          await supabaseAdmin
            .from('hospital_branches')
            .select('id')
            .eq('id', branchId)
            .eq('hospital_id', hospitalId)
            .eq('status', 'active')
            .maybeSingle();

        if (branchError) {
          console.error('Branch lookup failed:', branchError.message);
          return res.status(500).json({
            success: false,
            message: 'Unable to verify hospital branch',
          });
        }

        if (!branch) {
          return res.status(400).json({
            success: false,
            message: 'Active branch not found for this hospital',
          });
        }
      }

      const token = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256')
        .update(token)
        .digest('hex');

      const expiresAt = new Date(
        Date.now() + 24 * 60 * 60 * 1000
      ).toISOString();

      const { data: invitation, error: invitationError } =
        await supabaseAdmin
          .from('staff_invitations')
          .insert({
            hospital_id: hospitalId,
            branch_id: branchId || null,
            email: email.trim().toLowerCase(),
            invited_role: role,
            token_hash: tokenHash,
            invited_by: req.user.id,
            expires_at: expiresAt,
          })
          .select(
            'id, hospital_id, branch_id, email, invited_role, expires_at, created_at'
          )
          .single();

      if (invitationError) {
        console.error('Invitation creation failed:', invitationError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to create staff invitation',
        });
      }

      return res.status(201).json({
        success: true,
        message: 'Staff invitation created successfully',
        invitation,
        // Development only: return token so we can test acceptance later.
        invitationToken: token,
      });
    } catch (error) {
      console.error('Staff invitation error:', error.message);
      return res.status(500).json({
        success: false,
        message: 'An unexpected error occurred',
      });
    }
  }
);

router.post('/invitations/accept', authenticateUser, async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({
        success: false,
        message: 'Server database configuration is incomplete',
      });
    }

    const { token } = req.body ?? {};

    if (typeof token !== 'string' || token.length !== 64 ||
        !/^[0-9a-f]{64}$/i.test(token)) {
      return res.status(400).json({
        success: false,
        message: 'A valid invitation token is required',
      });
    }

    // Confirm the logged-in user has an active application profile.
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('id, email, account_status')
      .eq('id', req.user.id)
      .maybeSingle();

    if (profileError) {
      console.error('Profile lookup failed:', profileError.message);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify application profile',
      });
    }

    if (!profile || profile.account_status !== 'active' || !profile.email) {
      return res.status(403).json({
        success: false,
        message: 'An active application profile with an email is required',
      });
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');

    // Find the invitation by its stored hash, never by the raw token.
    const { data: invitation, error: invitationError } = await supabaseAdmin
      .from('staff_invitations')
      .select(
        'id, hospital_id, branch_id, email, invited_role, expires_at, accepted_at, accepted_by, revoked_at'
      )
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (invitationError) {
      console.error('Invitation lookup failed:', invitationError.message);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify invitation',
      });
    }

    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: 'Invitation not found or token is invalid',
      });
    }

    if (
      invitation.accepted_at ||
      invitation.accepted_by ||
      invitation.revoked_at
    ) {
      return res.status(409).json({
        success: false,
        message: 'Invitation has already been used or revoked',
      });
    }

    if (new Date(invitation.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({
        success: false,
        message: 'Invitation has expired',
      });
    }

    if (
      profile.email.trim().toLowerCase() !==
      invitation.email.trim().toLowerCase()
    ) {
      return res.status(403).json({
        success: false,
        message: 'Your account email does not match the invited email',
      });
    }

    const { data: hospital, error: hospitalError } = await supabaseAdmin
      .from('hospitals')
      .select('id, verification_status')
      .eq('id', invitation.hospital_id)
      .maybeSingle();

    if (hospitalError) {
      console.error('Hospital lookup failed:', hospitalError.message);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify hospital',
      });
    }

    if (!hospital || hospital.verification_status !== 'verified') {
      return res.status(409).json({
        success: false,
        message: 'Hospital is not currently verified',
      });
    }

    if (invitation.branch_id) {
      const { data: branch, error: branchError } = await supabaseAdmin
        .from('hospital_branches')
        .select('id')
        .eq('id', invitation.branch_id)
        .eq('hospital_id', invitation.hospital_id)
        .eq('status', 'active')
        .maybeSingle();

      if (branchError) {
        console.error('Branch lookup failed:', branchError.message);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital branch',
        });
      }

      if (!branch) {
        return res.status(409).json({
          success: false,
          message: 'The invited branch is no longer active',
        });
      }
    }

    // IMPORTANT:
    // These separate writes are NOT atomic. We will replace this section
    // with a PostgreSQL function before treating acceptance as production-ready.
    const { data: membership, error: membershipError } = await supabaseAdmin
      .from('staff_memberships')
      .insert({
        user_id: req.user.id,
        hospital_id: invitation.hospital_id,
        branch_id: invitation.branch_id,
        membership_role: invitation.invited_role,
        membership_status: 'active',
        verified_by: invitation.invited_by,
      })
      .select('id, user_id, hospital_id, branch_id, membership_role, membership_status')
      .single();

    if (membershipError) {
      console.error('Membership creation failed:', membershipError.message);

      if (membershipError.code === '23505') {
        return res.status(409).json({
          success: false,
          message: 'You already have this hospital membership',
        });
      }

      return res.status(500).json({
        success: false,
        message: 'Unable to create staff membership',
      });
    }

    const { data: accepted, error: acceptError } = await supabaseAdmin
      .from('staff_invitations')
      .update({
        accepted_at: new Date().toISOString(),
        accepted_by: req.user.id,
      })
      .eq('id', invitation.id)
      .is('accepted_at', null)
      .is('accepted_by', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle();

    if (acceptError || !accepted) {
      // Remove the membership created by this failed attempt.
      await supabaseAdmin
        .from('staff_memberships')
        .delete()
        .eq('id', membership.id)
        .eq('user_id', req.user.id);

      return res.status(409).json({
        success: false,
        message: 'Invitation could not be accepted; it may have been used or expired',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Staff invitation accepted successfully',
      membership,
    });
  } catch (error) {
    console.error('Invitation acceptance error:', error.message);
    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred',
    });
  }
});


export default router;
