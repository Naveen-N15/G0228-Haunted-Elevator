(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");
  const restartBtn = document.getElementById("restartBtn");
  const muteBtn = document.getElementById("muteBtn");

  const W = canvas.width;
  const H = canvas.height;

  // Layout constants
  const HUD_H = 64;
  const SHAFT_X = 120;
  const SHAFT_W = 500;
  const SHAFT_Y = HUD_H + 16;
  const SHAFT_H = H - SHAFT_Y - 20;
  const PANEL_X = SHAFT_X + SHAFT_W + 24;
  const PANEL_W = W - PANEL_X - 24;
  const NUM_FLOORS = 7;
  const FLOOR_H = SHAFT_H / NUM_FLOORS;

  // Audio system (procedural Web Audio API)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = "sine", gainVal = 0.08, slideTo = null) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function sfxSelect() {
    playTone(520, 0.08, "triangle", 0.07, 660);
  }

  function sfxArrive() {
    playTone(660, 0.14, "sine", 0.09);
    setTimeout(() => playTone(880, 0.22, "sine", 0.08), 70);
  }

  function sfxHit() {
    playTone(150, 0.35, "sawtooth", 0.14, 55);
  }

  function sfxWin() {
    [440, 554, 659, 880].forEach((f, i) => {
      setTimeout(() => playTone(f, 0.22, "triangle", 0.09), i * 90);
    });
  }

  function sfxLose() {
    [220, 185, 147, 110].forEach((f, i) => {
      setTimeout(() => playTone(f, 0.28, "sawtooth", 0.09), i * 120);
    });
  }

  // Game state
  const STATE = {
    TITLE: "TITLE",
    PLAYING: "PLAYING",
    LEVEL_CLEAR: "LEVEL_CLEAR",
    WIN: "WIN",
    LOSE: "LOSE",
  };

  let gameState = STATE.TITLE;
  let level = 1;
  let score = 0;
  let lives = 3;
  let timer = 0;
  let lastTime = 0;
  let screenShake = 0;
  let flashAlpha = 0;
  let statusMessage = "";
  let statusTimer = 0;

  // Player (Elevator Car)
  const player = {
    x: SHAFT_X + SHAFT_W / 2 - 26,
    y: 0,
    w: 52,
    h: 54,
    vx: 0,
    speedX: 280,
    speedY: 220,
    currentFloor: 1,
    targetFloor: 1,
    invulnTimer: 0,
    flicker: 1,
  };

  // Level objectives & hazards
  let stepIndex = 0; // For Level 1 two-step
  let targetFloors = []; // Active target floor numbers
  let completedTargets = new Set();
  let hazards = [];
  let particles = [];
  let floorButtons = [];

  const keys = {
    left: false,
    right: false,
  };

  function floorToY(floorNum) {
    // Floor 1 is at the bottom, Floor 7 at the top
    const idx = NUM_FLOORS - floorNum;
    return SHAFT_Y + idx * FLOOR_H + (FLOOR_H - player.h) / 2;
  }

  function yToNearestFloor(y) {
    const center = y + player.h / 2 - SHAFT_Y;
    const idx = Math.floor(center / FLOOR_H);
    return Math.max(1, Math.min(NUM_FLOORS, NUM_FLOORS - idx));
  }

  function buildFloorButtons() {
    floorButtons = [];
    const btnH = 44;
    const gap = 10;
    const startY = SHAFT_Y + 90;
    for (let f = NUM_FLOORS; f >= 1; f--) {
      const i = NUM_FLOORS - f;
      floorButtons.push({
        floor: f,
        x: PANEL_X + 18,
        y: startY + i * (btnH + gap),
        w: PANEL_W - 36,
        h: btnH,
      });
    }
  }

  function spawnParticles(x, y, color, count = 16) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 40 + Math.random() * 140;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        color,
        size: 2 + Math.random() * 3,
      });
    }
  }

  function setStatus(msg, duration = 2.2) {
    statusMessage = msg;
    statusTimer = duration;
  }

  function setupLevel(lvl) {
    level = lvl;
    hazards = [];
    completedTargets = new Set();
    player.x = SHAFT_X + SHAFT_W / 2 - player.w / 2;
    player.invulnTimer = 1.0;

    if (lvl === 1) {
      // Level 1: Clear two-step layout teaching floor selection against static obstacles
      timer = 45;
      player.currentFloor = 1;
      player.targetFloor = 1;
      player.y = floorToY(1);
      stepIndex = 0;
      targetFloors = [4]; // Step 1: Floor 4, Step 2: Floor 7
      setStatus("LEVEL 1: Reach Floor 4, then Floor 7. Avoid static spirits!", 3.5);

      // Static obstacles in shaft lanes
      hazards.push(
        createHazard("static", SHAFT_X + 70, floorToY(2) + 8, 44, 38, "Wraith"),
        createHazard("static", SHAFT_X + SHAFT_W - 114, floorToY(3) + 8, 44, 38, "Wraith"),
        createHazard("static", SHAFT_X + SHAFT_W / 2 - 24, floorToY(5) + 8, 48, 38, "Phantom"),
        createHazard("static", SHAFT_X + 80, floorToY(6) + 8, 44, 38, "Wraith"),
        createHazard("static", SHAFT_X + SHAFT_W - 124, floorToY(6) + 8, 44, 38, "Wraith")
      );
    } else {
      // Level 2: Dual simultaneous targets & dynamic hazards requiring precision
      timer = 55;
      player.currentFloor = 1;
      player.targetFloor = 1;
      player.y = floorToY(1);
      targetFloors = [3, 6]; // Dual simultaneous targets
      setStatus("LEVEL 2: Secure BOTH Floors 3 & 6! Watch moving spirits!", 3.5);

      // Dynamic patrolling & phasing hazards
      hazards.push(
        createHazard("patrol", SHAFT_X + 40, floorToY(2) + 8, 42, 36, "Specter", 150, SHAFT_X + 20, SHAFT_X + SHAFT_W - 62),
        createHazard("patrol", SHAFT_X + SHAFT_W - 90, floorToY(4) + 8, 42, 36, "Specter", -190, SHAFT_X + 20, SHAFT_X + SHAFT_W - 62),
        createHazard("patrol", SHAFT_X + 120, floorToY(5) + 8, 44, 36, "Banshee", 220, SHAFT_X + 20, SHAFT_X + SHAFT_W - 64),
        createHazard("phase", SHAFT_X + SHAFT_W / 2 - 26, floorToY(3) + 6, 52, 40, "Shadow", 0, 0, 0, 2.2),
        createHazard("phase", SHAFT_X + 90, floorToY(6) + 6, 46, 40, "Shadow", 0, 0, 0, 1.8),
        createHazard("static", SHAFT_X + SHAFT_W - 130, floorToY(6) + 8, 44, 38, "Wraith")
      );
    }
  }

  function createHazard(kind, x, y, w, h, label, vx = 0, minX = 0, maxX = 0, period = 2.0) {
    return {
      kind,
      x,
      y,
      w,
      h,
      label,
      vx,
      minX,
      maxX,
      period,
      phaseTimer: Math.random() * period,
      active: true,
      bobOffset: Math.random() * Math.PI * 2,
    };
  }

  function startGame() {
    ensureAudio();
    score = 0;
    lives = 3;
    setupLevel(1);
    gameState = STATE.PLAYING;
  }

  function selectFloor(f) {
    if (gameState !== STATE.PLAYING) return;
    if (f < 1 || f > NUM_FLOORS) return;
    if (player.targetFloor !== f) {
      player.targetFloor = f;
      sfxSelect();
    }
  }

  function rectOverlap(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function handlePlayerHit() {
    if (player.invulnTimer > 0) return;
    lives -= 1;
    player.invulnTimer = 1.6;
    screenShake = 12;
    flashAlpha = 0.55;
    sfxHit();
    spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ff4d6d", 22);

    if (lives <= 0) {
      gameState = STATE.LOSE;
      sfxLose();
    } else {
      setStatus("Supernatural encounter! Sanity damaged!", 2.0);
    }
  }

  function checkObjectives() {
    const targetY = floorToY(player.targetFloor);
    const arrived = Math.abs(player.y - targetY) < 2.5;
    if (!arrived) return;

    player.currentFloor = player.targetFloor;

    if (targetFloors.includes(player.currentFloor) && !completedTargets.has(player.currentFloor)) {
      completedTargets.add(player.currentFloor);
      score += 250 + Math.floor(timer * 5);
      sfxArrive();
      spawnParticles(player.x + player.w / 2, player.y + player.h / 2, "#ffd166", 20);

      if (level === 1) {
        if (stepIndex === 0) {
          stepIndex = 1;
          targetFloors = [7];
          setStatus("Step 1 complete! Now reach Floor 7!", 2.5);
        } else {
          score += 500;
          gameState = STATE.LEVEL_CLEAR;
          sfxWin();
        }
      } else if (level === 2) {
        if (completedTargets.size >= targetFloors.length) {
          score += 1000 + Math.floor(timer * 10);
          gameState = STATE.WIN;
          sfxWin();
        } else {
          const remaining = targetFloors.find((f) => !completedTargets.has(f));
          setStatus(`Floor ${player.currentFloor} secured! Now reach Floor ${remaining}!`, 2.5);
        }
      }
    }
  }

  function update(dt) {
    if (screenShake > 0) screenShake = Math.max(0, screenShake - dt * 35);
    if (flashAlpha > 0) flashAlpha = Math.max(0, flashAlpha - dt * 1.8);
    if (statusTimer > 0) statusTimer = Math.max(0, statusTimer - dt);

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    if (gameState !== STATE.PLAYING) return;

    // Timer
    timer -= dt;
    if (timer <= 0) {
      timer = 0;
      gameState = STATE.LOSE;
      sfxLose();
      return;
    }

    // Player horizontal dodge
    if (keys.left) player.x -= player.speedX * dt;
    if (keys.right) player.x += player.speedX * dt;
    player.x = Math.max(SHAFT_X + 10, Math.min(SHAFT_X + SHAFT_W - player.w - 10, player.x));

    // Player vertical travel toward targetFloor
    const destY = floorToY(player.targetFloor);
    const dy = destY - player.y;
    if (Math.abs(dy) > 1.5) {
      const step = Math.sign(dy) * Math.min(Math.abs(dy), player.speedY * dt);
      player.y += step;
    } else {
      player.y = destY;
    }

    player.currentFloor = yToNearestFloor(player.y);
    if (player.invulnTimer > 0) player.invulnTimer = Math.max(0, player.invulnTimer - dt);
    player.flicker = 0.85 + Math.sin(performance.now() * 0.02) * 0.15;

    // Update hazards
    const hitbox = {
      x: player.x + 6,
      y: player.y + 6,
      w: player.w - 12,
      h: player.h - 12,
    };

    for (const h of hazards) {
      h.bobOffset += dt * 3;
      if (h.kind === "patrol") {
        h.x += h.vx * dt;
        if (h.x <= h.minX) {
          h.x = h.minX;
          h.vx = Math.abs(h.vx);
        } else if (h.x >= h.maxX) {
          h.x = h.maxX;
          h.vx = -Math.abs(h.vx);
        }
      } else if (h.kind === "phase") {
        h.phaseTimer += dt;
        const cycle = h.phaseTimer % (h.period * 2);
        h.active = cycle < h.period;
      }

      if (h.active && rectOverlap(hitbox, h)) {
        handlePlayerHit();
      }
    }

    checkObjectives();
  }

  function drawHUD() {
    ctx.fillStyle = "#120f1c";
    ctx.fillRect(0, 0, W, HUD_H);
    ctx.strokeStyle = "#3a2f54";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, HUD_H);
    ctx.lineTo(W, HUD_H);
    ctx.stroke();

    ctx.font = "bold 14px Segoe UI, sans-serif";
    ctx.fillStyle = "#9d8ec2";
    ctx.fillText("LEVEL", 24, 24);
    ctx.fillText("SCORE", 130, 24);
    ctx.fillText("TIME", 260, 24);
    ctx.fillText("SANITY", 380, 24);
    ctx.fillText("TARGET FLOOR(S)", 540, 24);

    ctx.font = "bold 22px Consolas, monospace";
    ctx.fillStyle = "#f3ecff";
    ctx.fillText(`${level} / 2`, 24, 50);
    ctx.fillStyle = "#ffd166";
    ctx.fillText(`${score}`, 130, 50);

    ctx.fillStyle = timer <= 10 ? "#ff4d6d" : "#72efdd";
    ctx.fillText(`${Math.ceil(timer)}s`, 260, 50);

    // Sanity hearts/bars
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < lives ? "#ff4d6d" : "#2d243d";
      ctx.fillRect(380 + i * 34, 34, 26, 16);
      ctx.strokeStyle = "#6e3547";
      ctx.strokeRect(380 + i * 34, 34, 26, 16);
    }

    // Target floors display
    const targetsText = targetFloors
      .map((f) => (completedTargets.has(f) ? `[${f}✓]` : `F${f}`))
      .join("  ");
    ctx.fillStyle = "#ffd166";
    ctx.fillText(targetsText, 540, 50);
  }

  function drawShaft() {
    // Shaft background
    const grad = ctx.createLinearGradient(SHAFT_X, SHAFT_Y, SHAFT_X, SHAFT_Y + SHAFT_H);
    grad.addColorStop(0, "#0b0912");
    grad.addColorStop(1, "#161124");
    ctx.fillStyle = grad;
    ctx.fillRect(SHAFT_X, SHAFT_Y, SHAFT_W, SHAFT_H);

    // Guide cables
    ctx.strokeStyle = "rgba(140, 120, 180, 0.18)";
    ctx.lineWidth = 2;
    for (const cx of [SHAFT_X + 20, SHAFT_X + SHAFT_W / 2, SHAFT_X + SHAFT_W - 20]) {
      ctx.beginPath();
      ctx.moveTo(cx, SHAFT_Y);
      ctx.lineTo(cx, SHAFT_Y + SHAFT_H);
      ctx.stroke();
    }

    // Floor lines & labels
    for (let f = 1; f <= NUM_FLOORS; f++) {
      const idx = NUM_FLOORS - f;
      const fy = SHAFT_Y + idx * FLOOR_H;

      const isTarget = targetFloors.includes(f) && !completedTargets.has(f);
      const isDone = completedTargets.has(f);

      if (isTarget) {
        ctx.fillStyle = "rgba(255, 209, 102, 0.10)";
        ctx.fillRect(SHAFT_X, fy, SHAFT_W, FLOOR_H);
      } else if (isDone) {
        ctx.fillStyle = "rgba(114, 239, 221, 0.08)";
        ctx.fillRect(SHAFT_X, fy, SHAFT_W, FLOOR_H);
      }

      ctx.strokeStyle = "#2b223d";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(SHAFT_X, fy);
      ctx.lineTo(SHAFT_X + SHAFT_W, fy);
      ctx.stroke();

      // Floor number on left wall
      ctx.font = "bold 16px Consolas, monospace";
      ctx.fillStyle = isTarget ? "#ffd166" : isDone ? "#72efdd" : "#6f628c";
      ctx.fillText(`F${f}`, SHAFT_X - 42, fy + FLOOR_H / 2 + 6);

      if (isTarget) {
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.fillStyle = "#ffd166";
        ctx.fillText("TARGET", SHAFT_X + 10, fy + 16);
      }
    }

    ctx.strokeStyle = "#483a66";
    ctx.lineWidth = 3;
    ctx.strokeRect(SHAFT_X, SHAFT_Y, SHAFT_W, SHAFT_H);
  }

  function drawHazards() {
    for (const h of hazards) {
      const bob = Math.sin(h.bobOffset) * 3;
      const y = h.y + bob;

      if (h.kind === "phase" && !h.active) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.strokeStyle = "#9d4edd";
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(h.x, y, h.w, h.h);
        ctx.restore();
        continue;
      }

      ctx.save();
      // Spectral glow
      const color = h.kind === "static" ? "#e63946" : h.kind === "patrol" ? "#ff006e" : "#9d4edd";
      ctx.shadowColor = color;
      ctx.shadowBlur = 14;

      // Ghostly body
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(h.x, y, h.w, h.h, [16, 16, 6, 6]);
      ctx.fill();

      // Glowing eyes
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#fff";
      ctx.fillRect(h.x + h.w * 0.25, y + h.h * 0.32, 6, 6);
      ctx.fillRect(h.x + h.w * 0.62, y + h.h * 0.32, 6, 6);
      ctx.restore();
    }
  }

  function drawPlayer() {
    if (player.invulnTimer > 0 && Math.floor(player.invulnTimer * 12) % 2 === 0) {
      return;
    }

    ctx.save();
    // Elevator cable from top
    ctx.strokeStyle = "#8d82a8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(player.x + player.w / 2, SHAFT_Y);
    ctx.lineTo(player.x + player.w / 2, player.y);
    ctx.stroke();

    // Elevator car
    ctx.fillStyle = "#2b2438";
    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(player.x, player.y, player.w, player.h, 6);
    ctx.fill();
    ctx.stroke();

    // Warm interior window
    ctx.fillStyle = `rgba(255, 214, 110, ${player.flicker})`;
    ctx.fillRect(player.x + 10, player.y + 10, player.w - 20, player.h - 24);

    // Floor indicator on car
    ctx.fillStyle = "#181320";
    ctx.font = "bold 12px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`F${player.currentFloor}`, player.x + player.w / 2, player.y + player.h - 19);
    ctx.textAlign = "left";
    ctx.restore();
  }

  function drawPanel() {
    ctx.fillStyle = "#14101f";
    ctx.strokeStyle = "#3a2f54";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(PANEL_X, SHAFT_Y, PANEL_W, SHAFT_H, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#d4af37";
    ctx.font = "bold 15px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("ELEVATOR PANEL", PANEL_X + PANEL_W / 2, SHAFT_Y + 32);

    ctx.fillStyle = "#9d8ec2";
    ctx.font = "12px Segoe UI, sans-serif";
    ctx.fillText(`Current: F${player.currentFloor}  |  Target: F${player.targetFloor}`, PANEL_X + PANEL_W / 2, SHAFT_Y + 56);
    ctx.textAlign = "left";

    for (const b of floorButtons) {
      const isSelected = player.targetFloor === b.floor;
      const isTarget = targetFloors.includes(b.floor) && !completedTargets.has(b.floor);
      const isDone = completedTargets.has(b.floor);

      ctx.fillStyle = isSelected ? "#3d2f5e" : "#211a33";
      ctx.strokeStyle = isTarget ? "#ffd166" : isDone ? "#72efdd" : isSelected ? "#b388eb" : "#40345c";
      ctx.lineWidth = isTarget || isSelected ? 2.5 : 1.5;

      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.font = "bold 16px Consolas, monospace";
      ctx.fillStyle = isTarget ? "#ffd166" : isDone ? "#72efdd" : "#e6e1ef";
      ctx.fillText(`FLOOR ${b.floor}`, b.x + 16, b.y + 28);

      if (isTarget) {
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.fillText("OBJECTIVE", b.x + b.w - 78, b.y + 26);
      } else if (isDone) {
        ctx.font = "bold 11px Segoe UI, sans-serif";
        ctx.fillText("SECURED", b.x + b.w - 68, b.y + 26);
      }
    }
  }

  function drawOverlay(title, subtitle, actionText) {
    ctx.fillStyle = "rgba(8, 6, 13, 0.84)";
    ctx.fillRect(0, HUD_H, W, H - HUD_H);

    ctx.textAlign = "center";
    ctx.fillStyle = "#f3ecff";
    ctx.font = "bold 36px Segoe UI, sans-serif";
    ctx.fillText(title, W / 2, H / 2 - 40);

    ctx.fillStyle = "#c9bede";
    ctx.font = "17px Segoe UI, sans-serif";
    ctx.fillText(subtitle, W / 2, H / 2 + 4);

    ctx.fillStyle = "#ffd166";
    ctx.font = "bold 18px Segoe UI, sans-serif";
    ctx.fillText(actionText, W / 2, H / 2 + 54);
    ctx.textAlign = "left";
  }

  function render() {
    ctx.save();
    if (screenShake > 0) {
      const dx = (Math.random() - 0.5) * screenShake;
      const dy = (Math.random() - 0.5) * screenShake;
      ctx.translate(dx, dy);
    }

    ctx.fillStyle = "#09070e";
    ctx.fillRect(0, 0, W, H);

    drawHUD();
    drawShaft();
    drawHazards();
    drawPlayer();
    drawPanel();

    // Particles
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Status banner
    if (statusTimer > 0 && gameState === STATE.PLAYING) {
      ctx.fillStyle = "rgba(18, 14, 28, 0.9)";
      ctx.strokeStyle = "#ffd166";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(SHAFT_X + 20, SHAFT_Y + 12, SHAFT_W - 40, 34, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffd166";
      ctx.font = "bold 13px Segoe UI, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(statusMessage, SHAFT_X + SHAFT_W / 2, SHAFT_Y + 34);
      ctx.textAlign = "left";
    }

    // Damage flash
    if (flashAlpha > 0) {
      ctx.fillStyle = `rgba(255, 40, 70, ${flashAlpha})`;
      ctx.fillRect(0, 0, W, H);
    }

    // Overlays
    if (gameState === STATE.TITLE) {
      drawOverlay(
        "HAUNTED ELEVATOR",
        "Choose floors carefully and dodge supernatural encounters in the shaft.",
        "Press SPACE or Click Anywhere to Start"
      );
    } else if (gameState === STATE.LEVEL_CLEAR) {
      drawOverlay(
        "LEVEL 1 COMPLETE",
        `Score: ${score} — Prepare for dual targets and moving spirits!`,
        "Press SPACE or Click to Continue to Level 2"
      );
    } else if (gameState === STATE.WIN) {
      drawOverlay(
        "YOU ESCAPED THE HAUNTED ELEVATOR!",
        `Final Score: ${score} — All floors secured!`,
        "Press SPACE or R to Play Again"
      );
    } else if (gameState === STATE.LOSE) {
      drawOverlay(
        "CONSUMED BY THE SHAFT",
        `Final Score: ${score} — The spirits overwhelmed your elevator.`,
        "Press SPACE or R to Try Again"
      );
    }

    ctx.restore();
  }

  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
    lastTime = timestamp;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Input handlers
  window.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = true;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = true;

    if (e.key >= "1" && e.key <= String(NUM_FLOORS)) {
      selectFloor(Number(e.key));
    }
    if (e.key === "ArrowUp" || e.key === "w" || e.key === "W") {
      selectFloor(Math.min(NUM_FLOORS, player.targetFloor + 1));
    }
    if (e.key === "ArrowDown" || e.key === "s" || e.key === "S") {
      selectFloor(Math.max(1, player.targetFloor - 1));
    }
    if (e.key === "r" || e.key === "R") {
      startGame();
    }
    if (e.key === " ") {
      e.preventDefault();
      if (gameState === STATE.TITLE || gameState === STATE.WIN || gameState === STATE.LOSE) {
        startGame();
      } else if (gameState === STATE.LEVEL_CLEAR) {
        setupLevel(2);
        gameState = STATE.PLAYING;
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") keys.left = false;
    if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") keys.right = false;
  });

  canvas.addEventListener("click", (e) => {
    ensureAudio();
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    if (gameState === STATE.TITLE || gameState === STATE.WIN || gameState === STATE.LOSE) {
      startGame();
      return;
    }
    if (gameState === STATE.LEVEL_CLEAR) {
      setupLevel(2);
      gameState = STATE.PLAYING;
      return;
    }

    for (const b of floorButtons) {
      if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        selectFloor(b.floor);
        break;
      }
    }
  });

  restartBtn.addEventListener("click", () => {
    startGame();
  });

  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "Sound: OFF" : "Sound: ON";
  });

  buildFloorButtons();
  setupLevel(1);
  requestAnimationFrame(loop);
})();
