
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import readline from 'node:readline/promises';

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }
);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

try {
  const email = await rl.question('Test account email: ');
  const password = await rl.question('Test account password: ');

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    console.error('Sign-in failed:', error.message);
  } else {
    console.log('\nAccess token:\n');
    console.log(data.session.access_token);
    console.log('\nUse this token in your API request.');
  }
} finally {
  rl.close();
}
