
import { Router } from 'express';
import { supabaseAdmin } from '../config/supabase.js';
import { authenticateUser } from '../middleware/auth.middleware.js';

const router = Router();

router.post('/', authenticateUser, async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({
        success: false,
        message: 'Server database configuration is incomplete',
      });
    }

    const { name, registrationNumber, address, contactEmail, contactPhone } =
      req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Hospital name is required',
      });
    }

    // Confirm that the authenticated user has an application profile.
    const { data: profile, error: profileError } = await supabaseAdmin
      .from('users')
      .select('id, role, account_status')
      .eq('id', req.user.id)
      .maybeSingle();

    if (profileError) {
      console.error('Hospital registration profile check failed:', profileError.message);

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

    const { data: hospital, error } = await supabaseAdmin
      .from('hospitals')
      .insert({
        name: name.trim(),
        registration_number: registrationNumber?.trim() || null,
        address: address?.trim() || null,
        contact_email: contactEmail?.trim() || null,
        contact_phone: contactPhone?.trim() || null,
        verification_status: 'pending',
        created_by: profile.id,
      })
      .select(
        'id, name, registration_number, address, contact_email, contact_phone, verification_status, created_by, created_at'
      )
      .single();

    if (error) {
      console.error('Hospital registration failed:', error.message);

      if (error.code === '23505') {
        return res.status(409).json({
          success: false,
          message: 'A hospital with this registration number already exists',
        });
      }

      return res.status(500).json({
        success: false,
        message: 'Unable to register hospital',
      });
    }

    return res.status(201).json({
      success: true,
      message: 'Hospital registered and awaiting verification',
      hospital,
    });
  } catch (error) {
    console.error('Hospital registration error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred',
    });
  }
});

export default router;

