
import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { authenticateUser } from '../middleware/auth.middleware.js';

const router = Router();

// Register an existing patient at a hospital.
router.post(
  '/register-at-hospital',
  authenticateUser,
  async (req, res) => {
    try {
      const userId = req.user.id;
      const { hospitalId, branchId, patientId, localPatientNumber } =
        req.body;

      // 1. Validate required information.
      if (
        typeof hospitalId !== 'string' ||
        !hospitalId.trim() ||
        typeof patientId !== 'string' ||
        !patientId.trim() ||
        typeof localPatientNumber !== 'string' ||
        !localPatientNumber.trim() ||
        (branchId !== undefined &&
          branchId !== null &&
          (typeof branchId !== 'string' || !branchId.trim()))
      ) {
        return res.status(400).json({
          success: false,
          message:
            'hospitalId, patientId and localPatientNumber are required. branchId must be a valid string when provided.',
        });
      }

      const normalizedNumber = localPatientNumber.trim();

      if (normalizedNumber.length > 50) {
        return res.status(400).json({
          success: false,
          message:
            'Local patient number must be between 1 and 50 characters.',
        });
      }

      // 2. Verify the user's account.
      const { data: profile, error: profileError } =
        await supabaseAdmin
          .from('users')
          .select('id, account_status')
          .eq('id', userId)
          .maybeSingle();

      if (profileError) {
        console.error('Profile lookup failed:', profileError);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify account.',
        });
      }

      if (!profile || profile.account_status !== 'active') {
        return res.status(403).json({
          success: false,
          message: 'Your account is not active.',
        });
      }

      // 3. Verify that the hospital exists and is verified.
      const { data: hospital, error: hospitalError } =
        await supabaseAdmin
          .from('hospitals')
          .select('id, verification_status')
          .eq('id', hospitalId)
          .maybeSingle();

      if (hospitalError) {
        console.error('Hospital lookup failed:', hospitalError);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital.',
        });
      }

      if (!hospital || hospital.verification_status !== 'verified') {
        return res.status(403).json({
          success: false,
          message: 'Hospital is not verified.',
        });
      }

      // 4. Verify active hospital staff membership.
      let membershipQuery = supabaseAdmin
        .from('staff_memberships')
        .select('id, membership_role, branch_id')
        .eq('user_id', userId)
        .eq('hospital_id', hospitalId)
        .eq('membership_status', 'active')
        .in('membership_role', ['hospital_admin', 'doctor']);

      if (branchId) {
        membershipQuery = membershipQuery.or(
          `branch_id.eq.${branchId},branch_id.is.null`
        );
      } else {
        membershipQuery = membershipQuery.is('branch_id', null);
      }

      const { data: memberships, error: membershipError } =
        await membershipQuery;

      if (membershipError) {
        console.error('Membership lookup failed:', membershipError);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital membership.',
        });
      }

      if (!memberships || memberships.length === 0) {
        return res.status(403).json({
          success: false,
          message:
            'You are not authorized to register patients at this hospital.',
        });
      }

      // Prefer hospital-wide membership if one exists.
      const membership =
        memberships.find((item) => item.branch_id === null) ||
        memberships[0];

      // 5. Validate the requested branch and staff access.
      if (branchId) {
        const { data: branch, error: branchError } =
          await supabaseAdmin
            .from('hospital_branches')
            .select('id, hospital_id, status')
            .eq('id', branchId)
            .eq('hospital_id', hospitalId)
            .maybeSingle();

        if (branchError) {
          console.error('Branch lookup failed:', branchError);
          return res.status(500).json({
            success: false,
            message: 'Unable to verify hospital branch.',
          });
        }

        if (!branch || branch.status !== 'active') {
          return res.status(400).json({
            success: false,
            message:
              'The branch does not exist, does not belong to this hospital, or is inactive.',
          });
        }

        const hasBranchAccess = memberships.some(
          (item) =>
            item.branch_id === null || item.branch_id === branchId
        );

        if (!hasBranchAccess) {
          return res.status(403).json({
            success: false,
            message:
              'You are not authorized to register patients at this branch.',
          });
        }
      } else if (membership.branch_id !== null) {
        return res.status(403).json({
          success: false,
          message:
            'Branch-level staff must specify their assigned branch.',
        });
      }

      // 6. Verify that the patient exists.
      const { data: patient, error: patientError } =
        await supabaseAdmin
          .from('patients')
          .select('id, patient_code, user_id')
          .eq('id', patientId)
          .maybeSingle();

      if (patientError) {
        console.error('Patient lookup failed:', patientError);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify patient.',
        });
      }

      if (!patient) {
        return res.status(404).json({
          success: false,
          message:
            'Patient not found. Create or verify the patient profile first.',
        });
      }

      // 7. Check whether the patient is already registered
      // at this hospital.
      const { data: existingRegistration, error: registrationCheckError } =
        await supabaseAdmin
          .from('hospital_patient_registrations')
          .select('id, local_patient_number, status')
          .eq('patient_id', patientId)
          .eq('hospital_id', hospitalId)
          .maybeSingle();

      if (registrationCheckError) {
        console.error(
          'Registration lookup failed:',
          registrationCheckError
        );
        return res.status(500).json({
          success: false,
          message: 'Unable to check existing hospital registration.',
        });
      }

      if (existingRegistration) {
        return res.status(409).json({
          success: false,
          message: 'This patient is already registered at this hospital.',
          registration: existingRegistration,
        });
      }

      // 8. Create the hospital registration.
      const { data: registration, error: insertError } =
        await supabaseAdmin
          .from('hospital_patient_registrations')
          .insert({
            patient_id: patient.id,
            hospital_id: hospitalId,
            branch_id: branchId || null,
            local_patient_number: normalizedNumber,
            status: 'active',
          })
          .select(
            'id, patient_id, hospital_id, branch_id, local_patient_number, status, registered_at'
          )
          .single();

      if (insertError) {
        if (insertError.code === '23505') {
          return res.status(409).json({
            success: false,
            message:
              'This patient is already registered at the hospital, or the local patient number is already in use.',
          });
        }

        console.error('Registration insert failed:', insertError);
        return res.status(500).json({
          success: false,
          message: 'Unable to register patient at this hospital.',
        });
      }

      return res.status(201).json({
        success: true,
        message: 'Patient registered at the hospital successfully.',
        registration,
      });
    } catch (error) {
      console.error('Patient registration error:', error);
      return res.status(500).json({
        success: false,
        message: 'An unexpected error occurred.',
      });
    }
  }
);

// Search patients registered at a hospital.
router.get('/search', authenticateUser, async (req, res) => {
  try {
    const userId = req.user.id;
    const { hospitalId, branchId, q } = req.query;

    // 1. Validate the search request.
    if (
      typeof hospitalId !== 'string' ||
      !hospitalId.trim() ||
      typeof q !== 'string' ||
      !q.trim() ||
      (branchId !== undefined &&
        (typeof branchId !== 'string' || !branchId.trim()))
    ) {
      return res.status(400).json({
        success: false,
        message:
          'hospitalId and a non-empty search term (q) are required.',
      });
    }

    const searchTerm = q.trim();

    // 2. Validate pagination.
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    if (
      !Number.isSafeInteger(page) ||
      !Number.isSafeInteger(limit) ||
      page < 1 ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger((page - 1) * limit)
    ) {
      return res.status(400).json({
        success: false,
        message:
          'page must be positive and limit must be between 1 and 100.',
      });
    }

    // 3. Verify that the staff account is active.
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('id, account_status')
      .eq('id', userId)
      .maybeSingle();

    if (profileError) {
      console.error('Search profile lookup failed:', profileError);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify account.',
      });
    }

    if (!profile || profile.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: 'Your account is not active.',
      });
    }

    // 4. Verify the hospital.
    const { data: hospital, error: hospitalError } = await supabaseAdmin
      .from('hospitals')
      .select('id, verification_status')
      .eq('id', hospitalId)
      .maybeSingle();

    if (hospitalError) {
      console.error('Search hospital lookup failed:', hospitalError);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify hospital.',
      });
    }

    if (!hospital || hospital.verification_status !== 'verified') {
      return res.status(403).json({
        success: false,
        message: 'Hospital is not verified.',
      });
    }

    // 5. Verify active staff membership.
    let membershipQuery = supabaseAdmin
      .from('staff_memberships')
      .select('id, membership_role, branch_id')
      .eq('user_id', userId)
      .eq('hospital_id', hospitalId)
      .eq('membership_status', 'active')
      .in('membership_role', ['hospital_admin', 'doctor']);

    if (branchId) {
      membershipQuery = membershipQuery.or(
        `branch_id.eq.${branchId},branch_id.is.null`
      );
    } else {
      membershipQuery = membershipQuery.is('branch_id', null);
    }

    const { data: memberships, error: membershipError } =
      await membershipQuery;

    if (membershipError) {
      console.error('Search membership lookup failed:', membershipError);
      return res.status(500).json({
        success: false,
        message: 'Unable to verify hospital membership.',
      });
    }

    if (!memberships || memberships.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to search this hospital.',
      });
    }

    // 6. Validate branch access.
    if (branchId) {
      const { data: branch, error: branchError } = await supabaseAdmin
        .from('hospital_branches')
        .select('id, status')
        .eq('id', branchId)
        .eq('hospital_id', hospitalId)
        .maybeSingle();

      if (branchError) {
        console.error('Search branch lookup failed:', branchError);
        return res.status(500).json({
          success: false,
          message: 'Unable to verify hospital branch.',
        });
      }

      if (!branch || branch.status !== 'active') {
        return res.status(400).json({
          success: false,
          message: 'Branch is invalid or inactive.',
        });
      }

      const hasBranchAccess = memberships.some(
        (item) =>
          item.branch_id === null || item.branch_id === branchId
      );

      if (!hasBranchAccess) {
        return res.status(403).json({
          success: false,
          message: 'You are not authorized to search this branch.',
        });
      }
    } else if (!memberships.some((item) => item.branch_id === null)) {
      return res.status(403).json({
        success: false,
        message:
          'Branch-level staff must specify their assigned branch.',
      });
    }

    // 7. Search in the database using the SQL function.
    const { data: searchResult, error: searchError } =
      await supabaseAdmin.rpc('search_hospital_patients', {
        p_hospital_id: hospitalId,
        p_search_term: searchTerm,
        p_branch_id: branchId || null,
        p_limit: limit,
        p_offset: (page - 1) * limit,
      });

    if (searchError) {
      console.error('Patient database search failed:', searchError);
      return res.status(500).json({
        success: false,
        message: 'Unable to search hospital patients.',
      });
    }

    // 8. Validate the SQL function response.
    if (
      !searchResult ||
      !Number.isSafeInteger(searchResult.totalCount) ||
      !Array.isArray(searchResult.patients)
    ) {
      console.error('Unexpected search function response:', searchResult);
      return res.status(500).json({
        success: false,
        message: 'The database returned an unexpected search result.',
      });
    }

    return res.status(200).json({
      success: true,
      page,
      limit,
      count: searchResult.totalCount,
      patients: searchResult.patients,
    });
  } catch (error) {
    console.error('Patient search error:', error);
    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred.',
    });
  }
});

export default router;
