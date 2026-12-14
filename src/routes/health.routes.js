
import { Router } from 'express';
import { supabase, supabaseAdmin } from '../config/supabase.js';
import { authenticateUser } from '../middleware/auth.middleware.js';

const router = Router();

// Supabase database connection test
router.get('/supabase', async (req, res) => {
  try {
    const { error } = await supabase
      .from('users')
      .select('id')
      .limit(1);

    if (error) {
      console.error('Supabase health check failed:', error.message);

      return res.status(500).json({
        success: false,
        message: 'Supabase database query failed',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Supabase connection and database query succeeded',
    });
  } catch (error) {
    console.error('Supabase health check error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred',
    });
  }
});

// Protected authentication test
router.get('/protected', authenticateUser, (req, res) => {
  return res.status(200).json({
    success: true,
    message: 'Authentication successful',
    user: {
      id: req.user.id,
      email: req.user.email,
    },
  });
});

// Check whether the authenticated user has a public profile.
// Does not create or modify any records.
router.get('/profile-check', authenticateUser, async (req, res) => {
  try {
    if (!supabaseAdmin) {
  console.error('Supabase admin client is not configured');

  return res.status(500).json({
    success: false,
    message: 'Server database configuration is incomplete',
  });
}

const { data: profile, error } = await supabaseAdmin
  .from('users')
  .select('id, email, full_name, role, account_status')
  .eq('id', req.user.id)
  .maybeSingle();

    if (error) {
      console.error('Profile check failed:', error.message);

      return res.status(500).json({
        success: false,
        message: 'Unable to check user profile',
      });
    }

    if (!profile) {
      return res.status(404).json({
        success: false,
        profileExists: false,
        message:
          'No application profile is linked to this authenticated account.',
      });
    }

    return res.status(200).json({
      success: true,
      profileExists: true,
      profile: {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role,
        accountStatus: profile.account_status,
      },
    });
  } catch (error) {
    console.error('Profile check error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'An unexpected error occurred',
    });
  }
});

export default router;
