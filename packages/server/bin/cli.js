#!/usr/bin/env node

import { Command } from 'commander';
import { spawn, exec } from 'child_process';
import { promisify } from 'util';
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, openSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import chalk from 'chalk';
import { homedir } from 'os';
import fs from 'fs';
import { skillUpdateRetryCommand, updateInstallation } from '../lib/update.js';
import { AGENT_HELP, registerAgentCommands } from '../lib/cli-agent.js';
import { removeLegacyMcpRegistration } from '../lib/legacy-mcp.js';
import { PRODUCT_IDENTITY } from '../lib/product-identity.js';
import { T3Connection } from '../lib/t3.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Read version from package.json automatically
const packageJson = JSON.parse(readFileSync(join(__dirname, '../package.json'), 'utf8'));

const execAsync = promisify(exec);
const program = new Command();

// Configuration paths
const CONFIG_DIR = join(homedir(), PRODUCT_IDENTITY.dataDirectory);
const PID_FILE = join(CONFIG_DIR, 'server.pid');
const LOG_FILE = join(CONFIG_DIR, 'server.log');
const PORT = 3846;

// Ensure config directory exists
if (!existsSync(CONFIG_DIR)) {
  mkdirSync(CONFIG_DIR, { recursive: true });
}

// Helper functions
function isServerRunning() {
  if (!existsSync(PID_FILE)) {
    return false;
  }
  
  try {
    const pid = readFileSync(PID_FILE, 'utf8').trim();
    process.kill(parseInt(pid), 0); // Check if process exists
    return true;
  } catch (e) {
    // Process doesn't exist
    if (existsSync(PID_FILE)) {
      // Clean up stale PID file
      unlinkSync(PID_FILE);
    }
    return false;
  }
}

async function checkPort() {
  try {
    const response = await fetch(`http://127.0.0.1:${PORT}/health`);
    return response.ok;
  } catch (error) {
    return false;
  }
}

// Commands
program
  .name(PRODUCT_IDENTITY.cliCommand)
  .description('Local server and agent CLI for the Logbook Waypoint browser extension')
  .version(packageJson.version)
  .addHelpText('after', AGENT_HELP);

program
  .command('start')
  .description('Start the Logbook Waypoint server')
  .option('-f, --foreground', 'Keep the server attached to this terminal')
  .action(async (options) => {
    if (isServerRunning()) {
      console.log(chalk.yellow('✓ Server is already running'));
      console.log(chalk.gray(`  Port: ${PORT}`));
      console.log(chalk.gray(`  PID: ${readFileSync(PID_FILE, 'utf8').trim()}`));
      return;
    }

    console.log(chalk.blue('Starting Logbook Waypoint server...'));

    const serverPath = join(dirname(__dirname), 'lib', 'server.js');
    
    if (!options.foreground) {
      // Run as daemon
      const out = fs.openSync(LOG_FILE, 'a');
      const err = fs.openSync(LOG_FILE, 'a');
      
      const child = spawn('node', [serverPath], {
        detached: true,
        stdio: ['ignore', out, err],
        env: { ...process.env, NODE_ENV: 'production' }
      });
      
      child.unref();
      writeFileSync(PID_FILE, child.pid.toString());
      
      // Wait for server to start
      let attempts = 0;
      while (attempts < 10) {
        if (await checkPort()) {
          console.log(chalk.green(`✅ Logbook Waypoint server running on http://127.0.0.1:${PORT}`));
          console.log(chalk.gray(`   PID: ${child.pid}`));
          console.log(chalk.gray(`   Logs: ${LOG_FILE}`));
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
        attempts++;
      }
      
      if (attempts >= 10) {
        console.log(chalk.red('❌ Failed to start server. Check logs at:'));
        console.log(chalk.gray(`   ${LOG_FILE}`));
      }
    } else {
      // Run in foreground
      const child = spawn('node', [serverPath], {
        stdio: 'inherit',
        env: { ...process.env, NODE_ENV: 'production' }
      });
      
      writeFileSync(PID_FILE, child.pid.toString());
      
      child.on('exit', () => {
        if (existsSync(PID_FILE)) {
          unlinkSync(PID_FILE);
        }
      });
    }
  });

program
  .command('stop')
  .description('Stop the Logbook Waypoint server')
  .action(() => {
    if (!isServerRunning()) {
      console.log(chalk.yellow('Server is not running'));
      return;
    }
    
    try {
      const pid = readFileSync(PID_FILE, 'utf8').trim();
      process.kill(parseInt(pid), 'SIGTERM');
      
      if (existsSync(PID_FILE)) {
        unlinkSync(PID_FILE);
      }
      
      console.log(chalk.green('✅ Server stopped'));
    } catch (error) {
      console.log(chalk.red('❌ Failed to stop server:'), error.message);
    }
  });

program
  .command('restart')
  .description('Restart the Logbook Waypoint server')
  .action(async () => {
    console.log(chalk.blue('Restarting server...'));
    
    // Stop if running
    if (isServerRunning()) {
      try {
        const pid = readFileSync(PID_FILE, 'utf8').trim();
        process.kill(parseInt(pid), 'SIGTERM');
        
        if (existsSync(PID_FILE)) {
          unlinkSync(PID_FILE);
        }
        
        // Wait for process to stop
        await new Promise(resolve => setTimeout(resolve, 1000));
      } catch (error) {
        console.log(chalk.yellow('Warning:'), error.message);
      }
    }
    
    // Start with the default background behavior
    await program.parseAsync(['start'], { from: 'user' });
  });

program
  .command('status')
  .description('Check server status')
  .action(async () => {
    const running = isServerRunning();
    const portAvailable = await checkPort();
    
    if (running && portAvailable) {
      console.log(chalk.green('✅ Server is running'));
      console.log(chalk.gray(`   PID: ${readFileSync(PID_FILE, 'utf8').trim()}`));
      console.log(chalk.gray(`   Port: ${PORT}`));
      console.log(chalk.gray(`   URL: http://127.0.0.1:${PORT}`));
    } else if (running && !portAvailable) {
      console.log(chalk.yellow('⚠️  Server process exists but is not responding'));
      console.log(chalk.gray('   Try running: waypoint restart'));
    } else {
      console.log(chalk.gray('○ Server is not running'));
    }
  });

program
  .command('logs')
  .description('View server logs')
  .option('-f, --follow', 'Follow log output')
  .option('-n, --lines <number>', 'Number of lines to show', '50')
  .action((options) => {
    if (!existsSync(LOG_FILE)) {
      console.log(chalk.gray('No logs available yet'));
      return;
    }
    
    if (options.follow) {
      // Use tail -f
      const tail = spawn('tail', ['-f', LOG_FILE], { stdio: 'inherit' });
      
      process.on('SIGINT', () => {
        tail.kill();
        process.exit();
      });
    } else {
      // Show last N lines
      const tail = spawn('tail', ['-n', options.lines, LOG_FILE], { stdio: 'inherit' });
    }
  });

registerAgentCommands(program);

program
  .command('cleanup-mcp')
  .description('Remove the retired logbook-waypoint MCP server from global agent configurations')
  .action(async () => {
    try {
      await removeLegacyMcpRegistration();
      console.log(chalk.green('Removed the logbook-waypoint MCP registration where add-mcp found one.'));
    } catch (error) {
      console.error(chalk.red(error.message));
      process.exitCode = 1;
    }
  });

program
  .command('update')
  .description('Update this installation to the latest release')
  .action(async () => {
    try {
      const result = await updateInstallation(dirname(__dirname));
      console.log(chalk.green('Waypoint updated. Run waypoint restart to use the new server version.'));
      if (result?.skillUpdated === false) {
        console.log(chalk.yellow(`Waypoint skill update failed: ${result.skillError}`));
        console.log(chalk.gray(`Retry with: ${skillUpdateRetryCommand}`));
      }
    } catch (error) {
      console.error(chalk.red(error.message));
      process.exitCode = 1;
    }
  });

function openInBrowser(url) {
  const [command, args] = process.platform === 'darwin'
    ? ['open', [url]]
    : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

const t3Command = program
  .command('t3')
  .description('Connect Waypoint to T3 Code so the extension can nudge a T3 thread');

t3Command
  .command('login')
  .description('Authorize Waypoint with a T3 Code environment (one time)')
  .requiredOption('--url <mcp-url>', 'MCP URL from T3 Settings → Connections, e.g. http://127.0.0.1:3773/mcp')
  .action(async options => {
    const connection = new T3Connection({ directory: join(CONFIG_DIR, 't3') });
    try {
      const result = await connection.login(options.url, url => {
        console.error(`Authorize Waypoint in T3: ${url.href}`);
        openInBrowser(url.href);
      });
      console.log(chalk.green('✅ Waypoint is connected to T3 Code.'));
      if (result.previousRevoked === true) console.log(chalk.gray('   Revoked the previous T3 sign-in.'));
      if (result.previousRevoked === false) console.log(chalk.yellow('   Could not revoke the previous T3 sign-in; remove it in T3 if it is still listed.'));
      console.log(chalk.gray('   Turn on Settings → Send to T3 Code in the extension, then use the toolbar button.'));
    } catch (error) {
      console.error(chalk.red(`T3 login failed: ${error.message}`));
      process.exitCode = 1;
    }
  });

t3Command
  .command('status')
  .description('Show whether Waypoint is connected to T3 Code')
  .action(() => {
    const status = new T3Connection({ directory: join(CONFIG_DIR, 't3') }).status();
    console.log(status.connected ? `Connected to ${status.endpoint}` : 'Not connected. Run: waypoint t3 login --url <mcp-url>');
  });

t3Command
  .command('logout')
  .description('Revoke the T3 Code sign-in and forget it on this computer')
  .option('--local-only', 'Forget the sign-in here without asking T3 to revoke it')
  .action(async options => {
    const connection = new T3Connection({ directory: join(CONFIG_DIR, 't3') });
    try {
      const result = await connection.logout({ localOnly: options.localOnly === true });
      if (!result.removed) console.log('Not connected to T3 Code.');
      else if (result.revoked) console.log('Revoked the T3 sign-in and disconnected.');
      else console.log('Disconnected here. The sign-in may still be active in T3.');
    } catch (error) {
      console.error(chalk.red(`Could not revoke the T3 sign-in: ${error.message}`));
      console.error(chalk.gray('   The sign-in is still saved so you can retry. Use --local-only to forget it anyway.'));
      process.exitCode = 1;
    }
  });

await program.parseAsync(process.argv);
