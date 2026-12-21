#!/usr/bin/env node
/**
 * Local password hashing script for Hidden WUBian admin setup.
 * Run with: npm run hash-password
 * Reads your password without echoing it on screen and prints a bcrypt hash
 * to paste into ADMIN_PASSWORD_HASH in your local .env or Render dashboard.
 * NEVER share your password or hash in chat or commit .env to Git.
 */
import readline from 'node:readline';
import bcrypt from 'bcryptjs';

function promptHidden(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    const originalWrite = rl._writeToOutput;
    rl._writeToOutput = function maskedWrite(str) {
      if (rl.stdoutMuted) {
        if (str.includes('\r') || str.includes('\n')) {
          rl.output.write('\n');
        }
      } else {
        originalWrite.call(rl, str);
      }
    };

    rl.stdoutMuted = false;
    rl.question(promptText, (answer) => {
      rl.close();
      resolve(answer);
    });
    rl.stdoutMuted = true;
  });
}

async function main() {
  console.log('\nHidden WUBian — Admin Password Hasher (Local Only)');
  console.log('Your password will NOT appear on screen as you type.\n');

  const password = await promptHidden('Enter admin password (min 10 characters): ');
  if (!password || password.length < 10) {
    console.error('\nError: Please choose a strong password with at least 10 characters.');
    process.exit(1);
  }

  const confirm = await promptHidden('Confirm admin password: ');
  if (password !== confirm) {
    console.error('\nError: Passwords do not match.');
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);
  console.log('\nCopy ONLY the hash below and paste it after ADMIN_PASSWORD_HASH= in .env (or in Render):\n');
  console.log(hash);
  console.log('\nKeep this private. Never commit .env to Git.\n');
}

main().catch((err) => {
  console.error('Failed to hash password:', err?.message || err);
  process.exit(1);
});
