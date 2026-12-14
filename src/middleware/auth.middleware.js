
import { supabase } from '../config/supabase.js';

export async function authenticateUser(req, res, next) {
  try {
    // Read the Authorization header.
    const authorization = req.headers.authorization;

    // Reject requests without a Bearer token.
    if (!authorization || !authorization.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please provide a Bearer token.',
      });
    }

    // Extract the access token.
    const accessToken = authorization.slice(7).trim();

    if (!accessToken) {
      return res.status(401).json({
        success: false,
        message: 'Access token is missing.',
      });
    }

    // Ask Supabase Auth to validate the token and retrieve
    // the authenticated user's information.
    const { data, error } = await supabase.auth.getUser(accessToken);

    if (error || !data?.user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired access token.',
      });
    }

    // Attach the verified user to the request.
    // Subsequent middleware and controllers can use req.user.
    req.user = data.user;

    // Continue to the next middleware or route handler.
    return next();
  } catch (error) {
    console.error('Authentication middleware error:', error.message);

    return res.status(500).json({
      success: false,
      message: 'An unexpected authentication error occurred.',
    });
  }
}

