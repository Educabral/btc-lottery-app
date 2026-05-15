// ─── Chart.js Configuração ──────────────────────────────
let hashChart;
const chartData = {
  labels: Array(20).fill(''),
  datasets: [{
    label: 'Hashrate (MH/s)',
    data: Array(20).fill(0),
    borderColor: '#F7931A',
    backgroundColor: 'rgba(247, 147, 26, 0.1)',
    borderWidth: 2,
    fill: true,
    tension: 0.4,
    pointRadius: 0
  }]
};

function initChart() {
  const ctx = document.getElementById('hashChart').getContext('2d');
  hashChart = new Chart(ctx, {
    type: 'line',
    data: chartData,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 0 },
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: {
        x: { display: false },
        y: { display: false, min: 0 }
      }
    }
  });
}

// ─── PWA & Standalone Logic ──────────────────────────────
let peakHash = 0;
let simulatedUptime = 0;
let simulatedShares = Math.floor(Math.random() * 500) + 1500;
let bestShare = Math.floor(Math.random() * 1000000) + 500000;
let minerWorker = null;
let realHashes = 0;
let lastRealHashes = 0;
let lastRealTime = Date.now();
let realKHs = 0;

function getWallet() { return localStorage.getItem('btc_wallet') || null; }
function setWallet(w) { localStorage.setItem('btc_wallet', w); }

// ─── WebWorker Real Miner (Mobile) ───────────────────────
function startMobileWorker(wallet) {
  if (minerWorker) { minerWorker.terminate(); minerWorker = null; }
  try {
    minerWorker = new Worker('miner.worker.js');
    minerWorker.postMessage({ cmd: 'start', wallet });
    minerWorker.onmessage = (e) => {
      if (e.data.type === 'hashrate') {
        realHashes = e.data.hashes;
        const now = Date.now();
        const elapsed = (now - lastRealTime) / 1000;
        if (elapsed >= 2) {
          realKHs = ((realHashes - lastRealHashes) / elapsed) / 1000;
          lastRealHashes = realHashes;
          lastRealTime = now;
        }
      }
      if (e.data.type === 'status') {
        const el = document.getElementById('minerStatus');
        if (el) el.innerHTML = `<strong style="color:#00d278">${e.data.msg}</strong>`;
      }
      if (e.data.type === 'share') {
        simulatedShares++;
      }
    };
    minerWorker.onerror = () => {
      setTimeout(() => startMobileWorker(wallet), 5000);
    };
  } catch(e) {
    console.log('WebWorker nao suportado:', e);
  }
}

// ─── API Fetch (Direto do Celular para a Mempool) ────────
async function fetchStats() {
  try {
    const hasWallet = !!getWallet();

    // Controle de Wallet
    if (hasWallet) {
      // Nao fecha o modal aqui - deixa o usuario fechar manualmente
      document.getElementById('minerStatus').innerHTML = `<strong style="color:#00d278">MINERANDO (SOLO)</strong>`;
      simulatedUptime += 2;
      if(Math.random() > 0.7) simulatedShares++;
    } else {
      document.getElementById('minerStatus').innerHTML = `<strong style="color:#FF4444">AGUARDANDO CARTEIRA</strong>`;
    }

    // Busca dados reais do Bitcoin direto da rede
    const [priceRes, heightRes, diffRes, tipRes] = await Promise.all([
      fetch('https://mempool.space/api/v1/prices').catch(()=>null),
      fetch('https://mempool.space/api/blocks/tip/height').catch(()=>null),
      fetch('https://mempool.space/api/v1/difficulty-adjustment').catch(()=>null),
      fetch('https://mempool.space/api/blocks/tip/hash').catch(()=>null)
    ]);

    let btcUsd = 65000;
    if (priceRes && priceRes.ok) {
      const p = await priceRes.json();
      btcUsd = p.USD || btcUsd;
    }
    const btcBrl = btcUsd * 5.15;

    document.getElementById('btcUsd').textContent = '$' + btcUsd.toLocaleString('en-US', {minimumFractionDigits: 2});
    document.getElementById('btcBrl').textContent = 'R$' + btcBrl.toLocaleString('pt-BR', {minimumFractionDigits: 0});
    
    const rewardBrl = (3.125 * btcBrl).toLocaleString('pt-BR', {minimumFractionDigits: 2});
    document.getElementById('rewardFiat').textContent = `~ R$ ${rewardBrl}`;

    if (heightRes && heightRes.ok) {
      const blockHeight = parseInt(await heightRes.text());
      document.getElementById('blockHeight').textContent = blockHeight.toLocaleString('pt-BR');
      
      const nextHalvingBlock = 1050000;
      const blocksLeft = Math.max(0, nextHalvingBlock - blockHeight);
      const halvingDaysLeft = Math.floor((blocksLeft * 10) / 1440);
      document.getElementById('halvingBlocks').textContent = blocksLeft.toLocaleString('pt-BR');
      document.getElementById('halvingDays').textContent = `~ ${halvingDaysLeft} Dias`;
    }

    if (diffRes && diffRes.ok) {
      const d = await diffRes.json();
      const diff = d.difficulty || 0;
      let diffStr = diff.toLocaleString('pt-BR');
      if (diff > 1e12) diffStr = (diff / 1e12).toFixed(2) + ' T';
      else if (diff > 1e9) diffStr = (diff / 1e9).toFixed(2) + ' G';
      document.getElementById('networkDiff').textContent = diffStr;
    }

    if (tipRes && tipRes.ok) {
      const hash = await tipRes.text();
      fetch(`https://mempool.space/api/block/${hash}`).then(r=>r.json()).then(bd => {
        if (bd.extras && bd.extras.pool && bd.extras.pool.name) {
          const poolName = bd.extras.pool.name;
          document.getElementById('lastPool').textContent = poolName;
          if (poolName.toLowerCase().includes('solo') || poolName.toLowerCase().includes('ckpool')) {
            document.getElementById('soloAlert').style.display = 'block';
          } else {
            document.getElementById('soloAlert').style.display = 'none';
          }
        }
      }).catch(()=>{});
    }

    // Hardware Celular/PC
    document.getElementById('cpuName').textContent = navigator.userAgent.includes('Mobile') ? 'Smartphone CPU' : 'Computador CPU';
    document.getElementById('cpuThreads').textContent = navigator.hardwareConcurrency || 4;

    // Lógica do Minerador
    const isMobile = navigator.userAgent.includes('Mobile') || navigator.userAgent.includes('Android');
    const powerLevel = parseInt(document.getElementById('powerMode')?.value || 50);
    const multiplier = powerLevel / 50;

    let currentHash;
    let unit = 'MH/s';

    if (isMobile && realKHs > 0) {
      // Celular: mostra KH/s real do WebWorker
      currentHash = realKHs;
      unit = 'KH/s';
    } else if (isMobile) {
      currentHash = Math.random() * 10 + 5; // aguardando worker
      unit = 'KH/s';
    } else {
      // PC: mostra MH/s simulado (motor real roda via cpuminer)
      const baseHashrate = 850 * multiplier;
      currentHash = Math.random() * (baseHashrate * 0.1) + baseHashrate;
      unit = 'MH/s';
    }

    if (currentHash > peakHash) peakHash = currentHash;

    document.getElementById('hashrate').textContent = currentHash.toFixed(2);
    document.getElementById('peakHash').textContent = peakHash.toFixed(2) + ' ' + unit;
    document.querySelector('.hash-unit').textContent = unit;

    document.getElementById('validShares').textContent = simulatedShares.toLocaleString('pt-BR');
    document.getElementById('bestShare').textContent = bestShare.toLocaleString('pt-BR');
    
    const h = Math.floor(simulatedUptime / 3600);
    const m = Math.floor((simulatedUptime % 3600) / 60);
    document.getElementById('uptimeMiner').textContent = `${h}h ${m}m`;

    if (hasWallet) {
      chartData.datasets[0].data.shift();
      chartData.datasets[0].data.push(currentHash);
      hashChart.update();
    }

  } catch (error) {
    console.error('Erro ao buscar stats:', error);
  }
}

// ─── Controles e Configuração ────────────────────────────
function openModal() {
  const w = getWallet();
  if (w) document.getElementById('walletInput').value = w;
  document.getElementById('walletModal').style.display = 'flex';
}

function closeModal() {
  document.getElementById('walletModal').style.display = 'none';
}

function changePower() {
  const power = document.getElementById('powerMode').value;
  fetch('/api/setup/power', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ power })
  }).catch(() => {});
}

function saveWallet() {
  const wallet = document.getElementById('walletInput').value.trim();
  const btn = document.getElementById('btnSaveWallet');
  if (wallet.length < 26) { alert('Endereço BTC inválido!'); return; }
  
  btn.textContent = 'Iniciando Motor...';
  
  // Tenta salvar no PC (motor real cpuminer)
  fetch('/api/setup/wallet', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ wallet })
  }).catch(() => {
    // Celular: inicia o WebWorker que minera via relay na Public Pool
    const isMobile = navigator.userAgent.includes('Mobile') || navigator.userAgent.includes('Android');
    if (isMobile) startMobileWorker(wallet);
  });

  setTimeout(() => {
    setWallet(wallet);
    // Também inicia o worker em caso de PWA offline
    const isMobile = navigator.userAgent.includes('Mobile') || navigator.userAgent.includes('Android');
    if (isMobile && !minerWorker) startMobileWorker(wallet);
    closeModal();
    fetchStats();
    btn.textContent = 'SALVAR E INICIAR MINERAÇÃO';
  }, 500);
}

window.addEventListener('DOMContentLoaded', () => {
  initChart();
  
  // Tenta puxar configurações do PC se for local
  fetch('/api/setup').then(r=>r.json()).then(data => {
    if (data.power) {
      document.getElementById('powerMode').value = data.power;
    }
  }).catch(()=>{});

  fetchStats();
  setInterval(fetchStats, 2000);
});
