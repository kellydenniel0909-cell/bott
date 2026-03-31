const bedrock = require('bedrock-protocol');
const fs = require('fs');
const express = require('express');

let config;
let client;
let reconnectAttempts = 0;
let afkIntervals = [];
let lastConnectionError = null;
let isReconnecting = false;
let isConnected = false;
let playerPosition = { x: 0, y: 0, z: 0 };

// Error rate limiting (kept for other potential uses)
let lastPositionError = 0;
let lastWanderLog = 0;

function loadConfig() {
  try {
    if (fs.existsSync('config.json')) {
      config = JSON.parse(fs.readFileSync('config.json', 'utf8'));
      console.log('[✓] Configuration loaded successfully');
      return true;
    } else {
      console.log('[!] config.json not found. Please copy config.example.json to config.json and update it with your server details.');
      return false;
    }
  } catch (error) {
    console.error('[✗] Error loading config:', error.message);
    return false;
  }
}

function validateConfig() {
  const placeholderHosts = ['localhost', 'play.example.com', 'your.server.ip', 'example.com', 'your.bedrock.server.com'];
  
  if (!config.server || !config.server.host) {
    console.error('[✗] Server host is missing in config.json');
    return false;
  }
  
  if (placeholderHosts.includes(config.server.host.toLowerCase())) {
    console.error('[✗] Please update config.json with your actual server address.');
    console.error(`[✗] Current host "${config.server.host}" appears to be a placeholder.`);
    console.error('[i] Edit config.json and replace the host with your server\'s IP address or domain.');
    return false;
  }
  
  if (!config.account || !config.account.username) {
    console.error('[✗] Username is missing in config.json');
    return false;
  }
  
  return true;
}

async function disposeClient() {
  if (client) {
    console.log('[i] Cleaning up client instance...');
    try {
      clearAFKBehavior();
      client.removeAllListeners();
      
      await new Promise((resolve) => {
        if (client.connection) {
          client.once('close', () => {
            console.log('[i] Client connection closed');
            resolve();
          });
          try {
            client.disconnect();
          } catch (err) {
            console.log('[i] Client disconnect error:', err.message);
            resolve();
          }
          setTimeout(resolve, 1000);
        } else {
          resolve();
        }
      });
    } catch (err) {
      console.log('[i] Client cleanup error:', err.message);
    }
    client = null;
    isConnected = false;
  }
}

async function createClient() {
  if (isReconnecting) {
    return;
  }
  
  isReconnecting = true;
  await disposeClient();
  
  console.log(`\n[→] Creating Bedrock client with username: ${config.account.username}`);
  console.log(`[→] Target server: ${config.server.host}:${config.server.port}`);
  
  const clientOptions = {
    host: config.server.host,
    port: config.server.port,
    username: config.account.username,
    offline: config.account.offline !== undefined ? config.account.offline : true,
    onMsaCode: (data) => {
      console.log('\n[!] Microsoft Authentication Required');
      console.log(`[→] Please visit: ${data.verification_uri}`);
      console.log(`[→] Enter code: ${data.user_code}`);
      if (config.account.email) {
        console.log(`[i] Log in with: ${config.account.email}`);
      }
      console.log('[i] Waiting for authentication...\n');
    }
  };

  if (config.account.email) {
    clientOptions.profilesFolder = './cache';
  }

  if (config.server.version) {
    clientOptions.version = config.server.version;
  }

  try {
    client = bedrock.createClient(clientOptions);
  } catch (err) {
    console.error('[✗] Failed to create client:', err.message);
    isReconnecting = false;
    handleDisconnect('create_error');
    return;
  }

  client.on('join', () => {
    console.log('[✓] Bot joined the server successfully!');
    isConnected = true;
    reconnectAttempts = 0;
    lastConnectionError = null;
    isReconnecting = false;

    // AFK behavior will start after spawn when position is available
  });

  client.on('spawn', () => {
    console.log('[✓] Bot spawned in the world');

    // Ensure we have a valid position before starting AFK behavior
    setTimeout(() => {
      if (playerPosition.x !== 0 || playerPosition.y !== 0 || playerPosition.z !== 0) {
        if (config.afk.enabled) {
          startAFKBehavior();
        }
      } else {
        console.log('[!] Waiting for position update before starting AFK behavior...');
        // Retry in 2 seconds
        setTimeout(() => {
          if (config.afk.enabled) {
            startAFKBehavior();
          }
        }, 2000);
      }
    }, 1000);
  });

  client.on('move_player', (packet) => {
    if (packet.position) {
      const oldPos = { ...playerPosition };
      playerPosition = packet.position;

      // Only log position updates every 10 seconds or when significant movement occurs
      const distance = Math.sqrt(
        Math.pow(playerPosition.x - oldPos.x, 2) +
        Math.pow(playerPosition.y - oldPos.y, 2) +
        Math.pow(playerPosition.z - oldPos.z, 2)
      );

      const now = Date.now();
      if (distance > 5.0 || (now - lastWanderLog > 10000)) { // Log every 10 seconds or significant movement
        console.log(`[i] Position: ${playerPosition.x.toFixed(1)}, ${playerPosition.y.toFixed(1)}, ${playerPosition.z.toFixed(1)}`);
        lastWanderLog = now;
      }
    }
  });

  client.on('text', (packet) => {
    if (packet.message && !packet.message.includes('translation')) {
      console.log(`[Chat] ${packet.message}`);
    } else if (packet.parameters && packet.parameters.length > 0) {
      console.log(`[Chat] ${packet.parameters.join(' ')}`);
    }
  });

  client.on('disconnect', (packet) => {
    const reason = packet.message || 'Unknown reason';
    console.log(`[!] Disconnected from server: ${reason}`);
    isConnected = false;
    isReconnecting = false;
    handleDisconnect(reason);
  });

  client.on('kick', (packet) => {
    const reason = packet.message || 'Kicked by server';
    console.log(`[✗] Kicked from server: ${reason}`);
    isConnected = false;
    isReconnecting = false;
    handleDisconnect(reason);
  });

  client.on('error', (err) => {
    console.error(`[✗] Client error: ${err.message}`);
    
    if (err.message.includes('ENOTFOUND')) {
      lastConnectionError = 'ENOTFOUND';
      console.log('[!] Server address not found. Please check your config.json');
    } else if (err.message.includes('ECONNREFUSED')) {
      lastConnectionError = 'ECONNREFUSED';
      console.log('[!] Connection refused. Server may be offline or firewall is blocking.');
    } else if (err.message.includes('ETIMEDOUT') || err.message.includes('timed out')) {
      lastConnectionError = 'ETIMEDOUT';
      console.log('[!] Connection timed out. Server may be unreachable or Replit may be blocking UDP.');
    }
    
    isReconnecting = false;
    if (!isConnected) {
      handleDisconnect('error_before_join');
    }
  });

  client.on('close', () => {
    console.log('[i] Connection closed');
    if (isConnected) {
      isConnected = false;
      isReconnecting = false;
      handleDisconnect('connection_closed');
    } else if (!isReconnecting) {
      isReconnecting = false;
      handleDisconnect('close_before_join');
    }
  });
}

function startAFKBehavior() {
  console.log('[✓] Passive mob wandering behavior enabled - bot will wander around randomly!');

  // Ensure we have a valid position
  if (playerPosition.x === 0 && playerPosition.y === 0 && playerPosition.z === 0) {
    console.log('[!] Waiting for position update before starting AFK behavior...');
    setTimeout(() => startAFKBehavior(), 1000);
    return;
  }

  // Only log starting position once, not every time
  console.log(`[i] Bot starting at: ${playerPosition.x.toFixed(1)}, ${playerPosition.y.toFixed(1)}, ${playerPosition.z.toFixed(1)}`);

  // Simple wandering state
  let wanderState = {
    isMoving: false,
    moveStartTime: 0,
    pauseUntil: 0,
    currentTarget: null
  };

  // Generate random movement target
  function generateRandomTarget() {
    const distance = 3 + Math.random() * 7; // 3-10 blocks away
    const angle = Math.random() * 2 * Math.PI; // Random direction

    return {
      x: playerPosition.x + Math.cos(angle) * distance,
      y: playerPosition.y,
      z: playerPosition.z + Math.sin(angle) * distance
    };
  }

  // Move towards target position
  function moveTowards(targetPos, speed = 0.08) {
    const now = Date.now();

    // Additional validation to prevent undefined errors
    if (!targetPos || typeof targetPos.x !== 'number' || typeof targetPos.y !== 'number' || typeof targetPos.z !== 'number' ||
        !playerPosition || typeof playerPosition.x !== 'number' || typeof playerPosition.y !== 'number' || typeof playerPosition.z !== 'number') {
      // Silently skip movement if position data is not ready
      return true;
    }

    const dx = targetPos.x - playerPosition.x;
    const dy = targetPos.y - playerPosition.y;
    const dz = targetPos.z - playerPosition.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if (distance < 1.5) return true; // Reached destination (closer threshold for passive mob behavior)

    const normalizedX = dx / distance;
    const normalizedY = dy / distance;
    const normalizedZ = dz / distance;

    const moveX = normalizedX * speed;
    const moveY = normalizedY * speed;
    const moveZ = normalizedZ * speed;

    // Calculate yaw to face movement direction
    const yaw = Math.atan2(normalizedX, normalizedZ) * (180 / Math.PI);

    try {
      client.queue('player_auth_input', {
        pitch: 0,
        yaw: yaw,
        position: playerPosition,
        move_vector: { x: moveX, y: moveY, z: moveZ },
        head_yaw: yaw,
        input_data: (moveX !== 0 || moveZ !== 0) ? 1 : 0,
        input_mode: 1,
        play_mode: 0,
        tick: BigInt(Date.now())
      });
    } catch (err) {
      // Silently handle movement errors
    }

    return false;
  }

  // Main wandering behavior - runs every 100ms
  const wanderInterval = setInterval(() => {
    if (!client || !isConnected || !playerPosition || playerPosition.x === 0 && playerPosition.y === 0 && playerPosition.z === 0) {
      return; // Skip if not ready
    }

    const now = Date.now();

    // If currently pausing, wait until pause is over
    if (now < wanderState.pauseUntil) {
      return;
    }

    // If not moving, start a new movement
    if (!wanderState.isMoving) {
      wanderState.currentTarget = generateRandomTarget();
      wanderState.isMoving = true;
      wanderState.moveStartTime = now;

      // Only log wandering start every 30 seconds to reduce spam
      if (now - lastWanderLog > 30000) {
        console.log(`[i] Bot wandering around randomly`);
        lastWanderLog = now;
      }
    }

    // Move towards target
    if (moveTowards(wanderState.currentTarget)) {
      // Reached destination - pause for 2-5 seconds like passive mobs do
      wanderState.isMoving = false;
      wanderState.pauseUntil = now + 2000 + Math.random() * 3000;

      // Don't log every destination reached to reduce spam
      // console.log(`[i] Reached destination, pausing for ${(wanderState.pauseUntil - now).toFixed(0)}ms`);
    }
  }, config.afk.behaviorUpdateInterval);

  afkIntervals.push(wanderInterval);
}

function clearAFKBehavior() {
  afkIntervals.forEach(interval => clearInterval(interval));
  afkIntervals = [];
}

async function handleDisconnect(reason) {
  clearAFKBehavior();
  isReconnecting = false;
  isConnected = false;
  
  if (lastConnectionError === 'ENOTFOUND') {
    console.log('[✗] Cannot resolve server address. This is likely a configuration error.');
    console.log('[i] Please check the server host in config.json and restart the bot.');
    await disposeClient();
    return;
  }
  
  if (lastConnectionError === 'ETIMEDOUT') {
    console.log('[!] This may be due to Replit blocking UDP connections (required for Bedrock Edition).');
    console.log('[i] Consider running this bot locally or on a VPS with UDP support.');
  }
  
  if (!validateConfig()) {
    console.log('[✗] Configuration is invalid. Please fix config.json and restart the bot.');
    await disposeClient();
    return;
  }
  
  if (config.reconnect.enabled && reconnectAttempts < config.reconnect.maxAttempts) {
    reconnectAttempts++;
    console.log(`[→] Reconnecting in ${config.reconnect.delay / 1000} seconds... (Attempt ${reconnectAttempts}/${config.reconnect.maxAttempts})`);
    setTimeout(() => {
      createClient();
    }, config.reconnect.delay);
  } else if (reconnectAttempts >= config.reconnect.maxAttempts) {
    console.log('[✗] Max reconnection attempts reached.');
    console.log('[i] Please check your server details in config.json and restart the bot.');
    await disposeClient();
  }
}

process.on('SIGINT', async () => {
  console.log('\n[!] Shutting down bot...');
  await disposeClient();
  process.exit(0);
});

console.log('=== Minecraft Bedrock Edition AFK Bot ===');
console.log('Press Ctrl+C to stop the bot\n');

if (!loadConfig()) {
  console.log('\n[!] Please create a config.json file with your server details.');
  console.log('[!] You can copy config.example.json and modify it.');
  process.exit(1);
}

if (!validateConfig()) {
  console.log('\n[!] Please fix the configuration errors above and restart the bot.');
  process.exit(1);
}

createClient();

// Optional web server for graphics (only if port is available)
if (config.web && config.web.enabled !== false) {
  const port = config.web?.port || 3002;

  try {
    const app = express();

    app.get('/', (req, res) => {
      res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>Bot Graphics Renderer</title>
    <style>
      body { margin: 0; overflow: hidden; }
      canvas { display: block; }
    </style>
  </head>
  <body>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r155/three.min.js"></script>
    <script>
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
      const renderer = new THREE.WebGLRenderer();
      renderer.setSize(window.innerWidth, window.innerHeight);
      document.body.appendChild(renderer.domElement);

      const geometry = new THREE.BoxGeometry();
      const material = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
      const cube = new THREE.Mesh(geometry, material);
      scene.add(cube);

      camera.position.z = 5;

      function animate() {
        requestAnimationFrame(animate);
        cube.rotation.x += 0.01;
        cube.rotation.y += 0.01;
        renderer.render(scene, camera);
      }
      animate();
    </script>
  </body>
</html>
      `);
    });

    const server = app.listen(port, () => {
      console.log(`[i] Graphics renderer started on http://localhost:${port}`);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.log(`[i] Port ${port} already in use, skipping web server`);
      } else {
        console.log(`[i] Web server error: ${err.message}`);
      }
    });

  } catch (err) {
    console.log(`[i] Failed to start web server: ${err.message}`);
  }
}
