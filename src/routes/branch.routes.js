
import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { authenticateUser } from '../middleware/auth.middleware.js';

const router = Router();

router.post('/:hospitalId/branches', authenticateUser, async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({
        success: false,
        message: 'Server database configuration is incomplete',
      });
    }

    const { hospitalId } = req.params;
    const { branchName, address, contactPhone } = req.body ?? {};

    if (!branchName || typeof branchName !== 'string' || !branchName.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Branch name is required',
      });
    }

    // Verify the user's application profile.
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('id, account_status')
      .eq('id', req.user.id)
      .maybeSingle();

    if (profileError) {
      console.error('Branch profile check failed:', profileError.message);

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

    // Check for an active, hospital-wide administrator membership.
    const { data: membership, error: membershipError } = await supabaseAdmin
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
      console.error('Branch authorization check failed:', membershipError.message);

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

    // Do not allow branches to be created under an unverified hospital.
    const { data: hospital, error: hospitalError } = await supabaseAdmin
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
        message: 'Hospital must be verified before adding branches',
      });
    }

    const { data: branch, error: insertError } = await supabaseAdmin
      .from('hospital_branches')
      .insert({
        hospital_id: hospitalId,
        branch_name: branchName.trim(),
        address: typeof address === 'string' ? address.trim() || null : null,
        contact_phone:
          typeof contactPhone === 'string'
            ? contactPhone.trim() || null
            : null,
        status: 'active',
      })
      .select('id, hospital_id, branch_name, address, contact_phone, status, created_at')
      .single();

    if (insertError) {
      console.error('Branch creation failed:', insertError.message);

      if (insertError.code === '23505') {
        return res.status(409).json({
          success: false,
          message: 'This branch name already exists for the hospital',
        });
      }

      return res.status(500).json({
        success: false,
        message: 'Unable to create branch',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Hospital branch created successfully',
      branch,
    });
  } catch (error) {
    console.error('Branch creation error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred',
    });
  }
});

export default router;
