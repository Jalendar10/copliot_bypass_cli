"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getWebviewHtml = getWebviewHtml;
function nonce() {
    let text = "";
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (let i = 0; i < 32; i++)
        text += chars[Math.floor(Math.random() * chars.length)];
    return text;
}
function getWebviewHtml(webview) {
    const n = nonce();
    const csp = webview.cspSource;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${csp} 'unsafe-inline'; script-src 'nonce-${n}';">
<title>PR Monitor</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:var(--vscode-font-family);font-size:var(--vscode-font-size);color:var(--vscode-foreground);background:var(--vscode-editor-background);height:100vh;display:flex;flex-direction:column;overflow:hidden}
a{color:var(--vscode-textLink-foreground);text-decoration:none}
a:hover{text-decoration:underline}
button{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:none;padding:5px 12px;cursor:pointer;border-radius:3px;font-size:12px}
button:hover{background:var(--vscode-button-hoverBackground)}
button.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
button.secondary:hover{background:var(--vscode-button-secondaryHoverBackground)}
button.danger{background:#c0392b}
button.danger:hover{background:#e74c3c}
input,select,textarea{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border,#555);padding:5px 8px;border-radius:3px;font-size:12px;width:100%;font-family:inherit}
select option{background:var(--vscode-dropdown-background)}
label{font-size:11px;color:var(--vscode-descriptionForeground);display:block;margin-bottom:3px}
.form-row{margin-bottom:12px}
header{background:var(--vscode-titleBar-activeBackground);color:var(--vscode-titleBar-activeForeground);padding:10px 16px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--vscode-panel-border);flex-shrink:0}
header h1{font-size:14px;font-weight:600;display:flex;align-items:center;gap:8px}
.header-right{display:flex;align-items:center;gap:8px}
.poll-indicator{font-size:11px;color:var(--vscode-descriptionForeground)}
.poll-dot{width:8px;height:8px;border-radius:50%;background:#4caf50;display:inline-block;margin-right:4px}
.poll-dot.active{background:#2196f3;animation:pulse 1s infinite}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.4}}
nav{display:flex;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground);flex-shrink:0}
.tab-btn{padding:8px 16px;font-size:12px;background:transparent;color:var(--vscode-tab-inactiveForeground);border:none;border-bottom:2px solid transparent;cursor:pointer;border-radius:0}
.tab-btn:hover{background:var(--vscode-tab-hoverBackground);color:var(--vscode-foreground)}
.tab-btn.active{color:var(--vscode-tab-activeForeground);border-bottom-color:var(--vscode-focusBorder)}
.badge{background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);border-radius:10px;padding:1px 6px;font-size:10px;margin-left:4px}
main{flex:1;overflow:hidden;display:flex;flex-direction:column}
.tab-content{display:none;flex:1;overflow:hidden}
.tab-content.active{display:flex;flex-direction:column}
.scroll{overflow-y:auto;flex:1;padding:16px}
/* Overview */
.stats-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:20px}
.stat-card{background:var(--vscode-editor-inactiveSelectionBackground);border:1px solid var(--vscode-panel-border);border-radius:6px;padding:16px;text-align:center}
.stat-card .value{font-size:28px;font-weight:700;color:var(--vscode-textLink-foreground)}
.stat-card .label{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:4px}
.repo-status-list{margin-top:4px}
.repo-status-item{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--vscode-panel-border);font-size:12px}
.dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
.dot.green{background:#4caf50}.dot.yellow{background:#ff9800}.dot.red{background:#f44336}.dot.gray{background:#9e9e9e}
/* PR list / detail layout */
.prs-layout{display:flex;flex:1;overflow:hidden}
.prs-list{width:320px;flex-shrink:0;overflow-y:auto;border-right:1px solid var(--vscode-panel-border)}
.pr-item{padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--vscode-panel-border);transition:background 0.1s}
.pr-item:hover{background:var(--vscode-list-hoverBackground)}
.pr-item.selected{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
.pr-item-top{display:flex;align-items:center;gap:6px;margin-bottom:4px}
.pr-title{font-size:12px;font-weight:500;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pr-meta{font-size:11px;color:var(--vscode-descriptionForeground)}
.score-badge{border-radius:10px;padding:2px 7px;font-size:11px;font-weight:700;color:#fff;flex-shrink:0}
.status-pill{border-radius:10px;padding:2px 7px;font-size:10px;color:#fff;flex-shrink:0}
.pr-detail{flex:1;overflow-y:auto;padding:20px}
.pr-detail-empty{display:flex;align-items:center;justify-content:center;height:100%;color:var(--vscode-descriptionForeground);font-size:13px}
.detail-header{margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid var(--vscode-panel-border)}
.detail-title{font-size:16px;font-weight:600;margin-bottom:6px}
.detail-meta{font-size:12px;color:var(--vscode-descriptionForeground);display:flex;gap:16px;flex-wrap:wrap}
.score-bar-wrap{margin:16px 0}
.score-bar-label{font-size:12px;margin-bottom:6px;display:flex;justify-content:space-between}
.score-bar{height:8px;background:var(--vscode-editor-inactiveSelectionBackground);border-radius:4px;overflow:hidden}
.score-bar-fill{height:100%;border-radius:4px;transition:width 0.5s}
.section{margin-bottom:20px}
.section-title{font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:var(--vscode-descriptionForeground);margin-bottom:8px}
.vuln-table{width:100%;border-collapse:collapse;font-size:12px}
.vuln-table th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border);font-size:11px;color:var(--vscode-descriptionForeground)}
.vuln-table td{padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border);vertical-align:top}
.sev{border-radius:3px;padding:1px 6px;font-size:10px;font-weight:600;color:#fff}
.sev-critical{background:#7b1fa2}.sev-high{background:#c0392b}.sev-medium{background:#e67e22}.sev-low{background:#2980b9}.sev-info{background:#555}
.suggestion-list{list-style:none;counter-reset:s}
.suggestion-list li{counter-increment:s;padding:5px 0;padding-left:22px;position:relative;font-size:12px;border-bottom:1px solid var(--vscode-panel-border)}
.suggestion-list li:before{content:counter(s);position:absolute;left:0;top:5px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground);width:16px;height:16px;border-radius:50%;font-size:10px;display:flex;align-items:center;justify-content:center;text-align:center}
.pkg-list{list-style:none}
.pkg-list li{padding:5px 0;border-bottom:1px solid var(--vscode-panel-border);font-size:12px}
.action-bar{display:flex;gap:8px;margin-top:20px;padding-top:16px;border-top:1px solid var(--vscode-panel-border)}
.coverage-bar{height:6px;background:var(--vscode-editor-inactiveSelectionBackground);border-radius:3px;overflow:hidden;margin-top:4px}
.coverage-fill{height:100%;background:#4caf50;border-radius:3px}
.analyzing-msg{display:flex;align-items:center;gap:8px;color:var(--vscode-descriptionForeground);font-style:italic;font-size:12px}
.spinner{width:14px;height:14px;border:2px solid var(--vscode-focusBorder);border-top-color:transparent;border-radius:50%;animation:spin 0.8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
/* Repos tab */
.repo-list-table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:20px}
.repo-list-table th{text-align:left;padding:8px 10px;border-bottom:2px solid var(--vscode-panel-border);font-size:11px;color:var(--vscode-descriptionForeground);font-weight:600}
.repo-list-table td{padding:8px 10px;border-bottom:1px solid var(--vscode-panel-border);vertical-align:middle}
.repo-list-table tr:hover td{background:var(--vscode-list-hoverBackground)}
.add-repo-card{background:var(--vscode-editor-inactiveSelectionBackground);border:1px solid var(--vscode-panel-border);border-radius:6px;padding:20px;max-width:500px}
.add-repo-card h3{font-size:13px;margin-bottom:16px}
.inline-row{display:flex;gap:8px}
.inline-row .form-row{flex:1}
/* Settings tab */
.settings-section{max-width:480px;margin-bottom:28px}
.settings-section h3{font-size:13px;font-weight:600;margin-bottom:14px;padding-bottom:6px;border-bottom:1px solid var(--vscode-panel-border)}
.radio-group{display:flex;gap:16px}
.radio-group label{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--vscode-foreground);cursor:pointer}
.radio-group input[type=radio]{width:auto}
.range-wrap{display:flex;align-items:center;gap:8px}
.range-wrap input[type=range]{flex:1}
.range-wrap span{font-size:12px;min-width:30px;text-align:right}
.info-text{font-size:11px;color:var(--vscode-descriptionForeground);margin-top:4px}
.empty-state{text-align:center;padding:60px 20px;color:var(--vscode-descriptionForeground)}
.empty-state h3{font-size:16px;margin-bottom:8px;color:var(--vscode-foreground)}
.empty-state p{font-size:13px;margin-bottom:20px}
.no-results{padding:20px;text-align:center;color:var(--vscode-descriptionForeground);font-size:12px}
.pr-filters{padding:10px 14px;border-bottom:1px solid var(--vscode-panel-border);display:flex;gap:8px}
.pr-filters select{width:auto;font-size:11px;padding:3px 6px}
</style>
</head>
<body>
<header>
  <h1>&#x1F916; PR Monitor</h1>
  <div class="header-right">
    <span class="poll-indicator">
      <span class="poll-dot" id="pollDot"></span>
      <span id="pollLabel">Idle</span>
    </span>
    <button onclick="triggerPoll()">&#x21BB; Refresh</button>
  </div>
</header>

<nav>
  <button class="tab-btn active" onclick="switchTab('overview')">Overview</button>
  <button class="tab-btn" onclick="switchTab('prs')">Pull Requests <span class="badge" id="prBadge">0</span></button>
  <button class="tab-btn" onclick="switchTab('repos')">Repositories</button>
  <button class="tab-btn" onclick="switchTab('settings')">Settings</button>
</nav>

<main>
  <!-- OVERVIEW -->
  <div class="tab-content active scroll" id="tab-overview">
    <div class="stats-grid">
      <div class="stat-card"><div class="value" id="statAnalyzed">0</div><div class="label">PRs Analyzed</div></div>
      <div class="stat-card"><div class="value" id="statMerged">0</div><div class="label">Auto-Merged</div></div>
      <div class="stat-card"><div class="value" id="statRejected">0</div><div class="label">Rejected</div></div>
      <div class="stat-card"><div class="value" id="statAvgScore">-</div><div class="label">Avg Score</div></div>
    </div>
    <div style="margin-bottom:8px;font-size:12px;font-weight:600">Repositories</div>
    <div id="repoStatusList" class="repo-status-list"></div>
    <div style="margin-top:8px;font-size:11px;color:var(--vscode-descriptionForeground)" id="lastPollText"></div>
  </div>

  <!-- PULL REQUESTS -->
  <div class="tab-content" id="tab-prs">
    <div class="prs-layout">
      <div class="prs-list">
        <div class="pr-filters">
          <select id="filterStatus" onchange="renderPRList()">
            <option value="">All Statuses</option>
            <option value="pending_analysis">Pending</option>
            <option value="analyzing">Analyzing</option>
            <option value="awaiting_approval">Awaiting Approval</option>
            <option value="auto_merged">Auto-Merged</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="error">Error</option>
          </select>
          <select id="filterRepo" onchange="renderPRList()">
            <option value="">All Repos</option>
          </select>
        </div>
        <div id="prListContainer"></div>
      </div>
      <div class="pr-detail" id="prDetail">
        <div class="pr-detail-empty">Select a pull request to view analysis</div>
      </div>
    </div>
  </div>

  <!-- REPOSITORIES -->
  <div class="tab-content scroll" id="tab-repos">
    <div id="repoTableWrap"></div>
    <div class="add-repo-card">
      <h3>&#x2795; Add Repository</h3>
      <div class="form-row">
        <label>Platform</label>
        <select id="newPlatform" onchange="onPlatformChange()">
          <option value="github">GitHub</option>
          <option value="gitlab">GitLab</option>
        </select>
      </div>
      <div class="inline-row">
        <div class="form-row"><label>Host (API)</label><input id="newHost" value="api.github.com" placeholder="api.github.com"></div>
        <div class="form-row"><label>Owner / Namespace</label><input id="newOwner" placeholder="myorg"></div>
      </div>
      <div class="inline-row">
        <div class="form-row"><label>Repository</label><input id="newRepo" placeholder="myrepo"></div>
        <div class="form-row"><label>Target Branch</label><input id="newBranch" value="main" placeholder="main"></div>
      </div>
      <div class="form-row"><label>Personal Access Token</label><input type="password" id="newToken" placeholder="ghp_... or glpat-..."></div>
      <div class="form-row">
        <label>Merge Mode</label>
        <div class="radio-group">
          <label><input type="radio" name="newMode" value="auto"> Auto</label>
          <label><input type="radio" name="newMode" value="threshold" checked> Threshold</label>
          <label><input type="radio" name="newMode" value="manual"> Manual</label>
        </div>
      </div>
      <div class="form-row" id="thresholdRow">
        <label>Auto-merge if score &ge; <span id="newThreshVal">80</span></label>
        <div class="range-wrap"><input type="range" min="0" max="100" value="80" id="newThreshold" oninput="document.getElementById('newThreshVal').textContent=this.value"><span id="newThreshValR">80</span></div>
      </div>
      <div style="display:flex;gap:8px;margin-top:4px">
        <button onclick="addRepo()">Add Repository</button>
        <span id="addRepoError" style="color:#e74c3c;font-size:11px;align-self:center"></span>
      </div>
    </div>
  </div>

  <!-- SETTINGS -->
  <div class="tab-content scroll" id="tab-settings">
    <div class="settings-section">
      <h3>AI Model</h3>
      <div class="form-row">
        <label>Copilot Model</label>
        <select id="settingModel"></select>
        <div class="info-text">Models provided by GitHub Copilot extension</div>
      </div>
    </div>
    <div class="settings-section">
      <h3>Polling</h3>
      <div class="form-row">
        <label>Poll Interval (seconds)</label>
        <input type="number" id="settingInterval" min="10" max="3600" value="60" style="width:100px">
      </div>
    </div>
    <div class="settings-section">
      <h3>Merge Defaults</h3>
      <div class="form-row">
        <label>Default Mode</label>
        <div class="radio-group">
          <label><input type="radio" name="settingMode" value="auto"> Auto</label>
          <label><input type="radio" name="settingMode" value="threshold" checked> Threshold</label>
          <label><input type="radio" name="settingMode" value="manual"> Manual</label>
        </div>
      </div>
      <div class="form-row">
        <label>Default Score Threshold: <span id="settingThreshVal">80</span></label>
        <div class="range-wrap"><input type="range" min="0" max="100" value="80" id="settingThreshold" oninput="document.getElementById('settingThreshVal').textContent=this.value;document.getElementById('settingThreshValR').textContent=this.value"><span id="settingThreshValR">80</span></div>
      </div>
      <div class="form-row">
        <label>Max Diff Lines (truncation limit)</label>
        <input type="number" id="settingMaxDiff" min="200" max="20000" value="2000" style="width:100px">
      </div>
    </div>
    <button onclick="saveSettings()">Save Settings</button>
    <span id="settingsSaved" style="margin-left:10px;font-size:11px;color:#4caf50;display:none">&#x2713; Saved</span>
  </div>
</main>

<script nonce="${n}">
(function(){
var vscode = acquireVsCodeApi();
var state = { repos:[], prRecords:{}, settings:{}, stats:{} };
var selectedPrKey = null;

// ── incoming messages ─────────────────────────────────────────────────────
window.addEventListener('message', function(e){
  var msg = e.data;
  if(msg.type === 'stateUpdate'){ state = msg.payload; fullRender(); }
  else if(msg.type === 'prUpdate'){
    state.prRecords[msg.payload.prKey] = msg.payload.record;
    renderPRList();
    renderOverview();
    if(selectedPrKey === msg.payload.prKey) renderPRDetail(selectedPrKey);
  }
  else if(msg.type === 'pollStatus'){
    var dot = document.getElementById('pollDot');
    var lbl = document.getElementById('pollLabel');
    if(msg.payload.polling){
      dot.className='poll-dot active';
      lbl.textContent='Polling...';
    } else {
      dot.className='poll-dot';
      lbl.textContent='Next: '+msg.payload.nextPollIn+'s';
    }
  }
  else if(msg.type === 'models'){
    var sel = document.getElementById('settingModel');
    sel.innerHTML = '';
    msg.payload.models.forEach(function(m){
      var opt = document.createElement('option');
      opt.value = m; opt.textContent = m;
      if(state.settings && state.settings.selectedModel === m) opt.selected = true;
      sel.appendChild(opt);
    });
  }
  else if(msg.type === 'error'){
    showError(msg.payload.message);
  }
});

// ── state → render ────────────────────────────────────────────────────────
function fullRender(){
  renderOverview();
  renderPRList();
  renderRepoTable();
  applySettings();
  updateRepoFilter();
  var badge = document.getElementById('prBadge');
  var open = Object.values(state.prRecords).filter(function(r){ return r.status !== 'closed'; }).length;
  badge.textContent = open;
}

function renderOverview(){
  var s = state.stats || {};
  document.getElementById('statAnalyzed').textContent = s.totalAnalyzed || 0;
  document.getElementById('statMerged').textContent = s.totalAutoMerged || 0;
  document.getElementById('statRejected').textContent = s.totalRejected || 0;
  document.getElementById('statAvgScore').textContent = s.averageScore ? Math.round(s.averageScore) : '-';
  document.getElementById('lastPollText').textContent = s.lastPollAt ? 'Last polled: ' + new Date(s.lastPollAt).toLocaleString() : '';

  var wrap = document.getElementById('repoStatusList');
  if(!state.repos || state.repos.length === 0){
    wrap.innerHTML = '<div style="font-size:12px;color:var(--vscode-descriptionForeground);padding:8px 0">No repositories configured. Go to the Repositories tab to add one.</div>';
    return;
  }
  wrap.innerHTML = state.repos.map(function(r){
    var prs = Object.values(state.prRecords).filter(function(rec){ return rec.pr.repoId === r.id && rec.status !== 'closed'; });
    return '<div class="repo-status-item"><span class="dot green"></span><strong>' + r.owner + '/' + r.repo + '</strong><span style="font-size:11px;color:var(--vscode-descriptionForeground)">' + r.platform + ' · ' + r.targetBranch + ' · ' + prs.length + ' open PR(s)</span></div>';
  }).join('');
}

function renderPRList(){
  var filterStatus = document.getElementById('filterStatus').value;
  var filterRepo = document.getElementById('filterRepo').value;
  var records = Object.entries(state.prRecords || {});

  records = records.filter(function(pair){
    var rec = pair[1];
    if(filterStatus && rec.status !== filterStatus) return false;
    if(filterRepo && rec.pr.repoId !== filterRepo) return false;
    return true;
  });

  records.sort(function(a, b){
    return new Date(b[1].lastUpdatedAt).getTime() - new Date(a[1].lastUpdatedAt).getTime();
  });

  var container = document.getElementById('prListContainer');
  if(records.length === 0){
    container.innerHTML = '<div class="no-results">No pull requests found</div>';
    return;
  }

  container.innerHTML = records.map(function(pair){
    var key = pair[0]; var rec = pair[1];
    var score = rec.analysis ? rec.analysis.score : null;
    var scoreBadge = score !== null ? '<span class="score-badge" style="background:' + scoreColor(score) + '">' + score + '</span>' : '';
    var statusBadge = '<span class="status-pill" style="background:' + statusColor(rec.status) + '">' + statusLabel(rec.status) + '</span>';
    var repo = repoById(rec.pr.repoId);
    var repoLabel = repo ? (repo.owner + '/' + repo.repo) : '';
    var isSelected = key === selectedPrKey ? ' selected' : '';
    return '<div class="pr-item' + isSelected + '" onclick="selectPR(\'' + key + '\')">' +
      '<div class="pr-item-top">' + scoreBadge + '<span class="pr-title">' + esc(rec.pr.title) + '</span>' + statusBadge + '</div>' +
      '<div class="pr-meta">#' + rec.pr.number + ' · ' + esc(rec.pr.author) + ' → ' + esc(rec.pr.baseBranch) + ' · ' + esc(repoLabel) + '</div>' +
      '</div>';
  }).join('');
}

function renderPRDetail(key){
  var detail = document.getElementById('prDetail');
  if(!key){ detail.innerHTML = '<div class="pr-detail-empty">Select a pull request to view analysis</div>'; return; }
  var rec = state.prRecords[key];
  if(!rec){ detail.innerHTML = '<div class="pr-detail-empty">Not found</div>'; return; }
  var pr = rec.pr;
  var a = rec.analysis;
  var repo = repoById(pr.repoId);

  var html = '<div class="detail-header">';
  html += '<div class="detail-title"><a href="' + pr.url + '">#' + pr.number + ' ' + esc(pr.title) + '</a></div>';
  html += '<div class="detail-meta">';
  html += '<span>by <strong>' + esc(pr.author) + '</strong></span>';
  html += '<span>' + esc(pr.headBranch) + ' &#x2192; ' + esc(pr.baseBranch) + '</span>';
  if(repo) html += '<span>' + repo.platform + ': ' + esc(repo.owner + '/' + repo.repo) + '</span>';
  html += '<span style="color:#4caf50">+' + pr.linesAdded + '</span><span style="color:#f44336">-' + pr.linesRemoved + '</span>';
  html += '</div></div>';

  if(rec.status === 'analyzing'){
    html += '<div class="analyzing-msg"><div class="spinner"></div>Analyzing with Copilot AI...</div>';
  } else if(rec.status === 'pending_analysis'){
    html += '<div class="analyzing-msg">Waiting to analyze...</div>';
  } else if(rec.status === 'error'){
    html += '<div style="color:#f44336;font-size:12px;margin-bottom:16px">&#x26A0; Error: ' + esc(rec.error || 'Unknown error') + '</div>';
    html += '<button onclick="retryAnalysis(\'' + key + '\')">Retry Analysis</button>';
  }

  if(a){
    var scoreCol = scoreColor(a.score);
    html += '<div class="score-bar-wrap"><div class="score-bar-label"><span>AI Score</span><span style="color:' + scoreCol + ';font-weight:700">' + a.score + '/100</span></div>';
    html += '<div class="score-bar"><div class="score-bar-fill" style="width:' + a.score + '%;background:' + scoreCol + '"></div></div></div>';

    html += '<div class="section"><div class="section-title">Summary</div><div style="font-size:12px;line-height:1.6">' + esc(a.summary) + '</div></div>';

    html += '<div class="section"><div class="section-title">Vulnerabilities (' + a.vulnerabilities.length + ')</div>';
    if(a.vulnerabilities.length === 0){
      html += '<div style="font-size:12px;color:#4caf50">&#x2713; No vulnerabilities detected</div>';
    } else {
      html += '<table class="vuln-table"><tr><th>Severity</th><th>Description</th><th>Location</th></tr>';
      a.vulnerabilities.forEach(function(v){
        html += '<tr><td><span class="sev sev-' + v.severity + '">' + v.severity + '</span></td><td style="font-size:12px">' + esc(v.description) + '</td><td style="font-size:11px;color:var(--vscode-descriptionForeground)">' + esc(v.location || '—') + '</td></tr>';
      });
      html += '</table>';
    }
    html += '</div>';

    if(a.packageIssues && a.packageIssues.length > 0){
      html += '<div class="section"><div class="section-title">Package Issues (' + a.packageIssues.length + ')</div><ul class="pkg-list">';
      a.packageIssues.forEach(function(p){
        html += '<li><strong>' + esc(p.packageName) + '</strong>: ' + esc(p.issue) + (p.severity ? ' <span class="sev sev-' + p.severity + '">' + p.severity + '</span>' : '') + '</li>';
      });
      html += '</ul></div>';
    }

    if(a.testCoverageEstimate !== null && a.testCoverageEstimate !== undefined){
      html += '<div class="section"><div class="section-title">Estimated Test Coverage</div>';
      html += '<div style="font-size:13px;font-weight:600;margin-bottom:4px">' + a.testCoverageEstimate + '%</div>';
      html += '<div class="coverage-bar"><div class="coverage-fill" style="width:' + a.testCoverageEstimate + '%;background:' + (a.testCoverageEstimate >= 70 ? '#4caf50' : a.testCoverageEstimate >= 40 ? '#ff9800' : '#f44336') + '"></div></div></div>';
    }

    if(a.suggestions && a.suggestions.length > 0){
      html += '<div class="section"><div class="section-title">Suggestions</div><ol class="suggestion-list">';
      a.suggestions.forEach(function(s){ html += '<li>' + esc(s) + '</li>'; });
      html += '</ol></div>';
    }
  }

  // Action buttons
  html += '<div class="action-bar">';
  if(rec.status === 'awaiting_approval'){
    html += '<button onclick="approvePR(\'' + key + '\')">&#x2713; Approve &amp; Merge</button>';
    html += '<button class="danger" onclick="rejectPR(\'' + key + '\')">&#x2717; Reject</button>';
  }
  if(rec.status === 'error' || rec.status === 'rejected'){
    html += '<button class="secondary" onclick="retryAnalysis(\'' + key + '\')">&#x21BA; Re-analyze</button>';
  }
  if(rec.status === 'auto_merged' || rec.status === 'approved'){
    html += '<span style="font-size:12px;color:#4caf50">&#x2713; Merged</span>';
  }
  if(rec.status === 'merge_failed'){
    html += '<span style="font-size:12px;color:#f44336">&#x26A0; Merge failed — please merge manually</span>';
    html += ' <a href="' + pr.url + '" style="font-size:12px">Open PR</a>';
  }
  html += '</div>';

  detail.innerHTML = html;
}

function renderRepoTable(){
  var wrap = document.getElementById('repoTableWrap');
  if(!state.repos || state.repos.length === 0){
    wrap.innerHTML = '';
    return;
  }
  var html = '<table class="repo-list-table"><tr><th>Platform</th><th>Repository</th><th>Branch</th><th>Mode</th><th>Threshold</th><th>Actions</th></tr>';
  state.repos.forEach(function(r){
    var mode = r.autoMerge ? 'auto' : 'threshold';
    html += '<tr><td>' + r.platform + '</td><td>' + esc(r.owner + '/' + r.repo) + '</td><td>' + esc(r.targetBranch) + '</td><td>' + mode + '</td><td>' + r.mergeThreshold + '</td>';
    html += '<td><button class="danger" onclick="removeRepo(\'' + r.id + '\')">Remove</button></td></tr>';
  });
  html += '</table>';
  wrap.innerHTML = html;
}

function applySettings(){
  var s = state.settings || {};
  if(s.pollIntervalSeconds) document.getElementById('settingInterval').value = s.pollIntervalSeconds;
  if(s.defaultThreshold !== undefined){
    document.getElementById('settingThreshold').value = s.defaultThreshold;
    document.getElementById('settingThreshVal').textContent = s.defaultThreshold;
    document.getElementById('settingThreshValR').textContent = s.defaultThreshold;
  }
  if(s.maxDiffLines) document.getElementById('settingMaxDiff').value = s.maxDiffLines;
  if(s.mergeMode){
    var radios = document.querySelectorAll('[name="settingMode"]');
    radios.forEach(function(r){ r.checked = r.value === s.mergeMode; });
  }
}

function updateRepoFilter(){
  var sel = document.getElementById('filterRepo');
  var val = sel.value;
  sel.innerHTML = '<option value="">All Repos</option>';
  (state.repos || []).forEach(function(r){
    var opt = document.createElement('option');
    opt.value = r.id; opt.textContent = r.owner + '/' + r.repo;
    if(opt.value === val) opt.selected = true;
    sel.appendChild(opt);
  });
}

// ── user actions ──────────────────────────────────────────────────────────
function selectPR(key){
  selectedPrKey = key;
  renderPRList();
  renderPRDetail(key);
  switchTab('prs');
}

function approvePR(key){ vscode.postMessage({ type:'approvePR', payload:{ prKey:key } }); }
function rejectPR(key){ vscode.postMessage({ type:'rejectPR', payload:{ prKey:key } }); }
function retryAnalysis(key){ vscode.postMessage({ type:'retryAnalysis', payload:{ prKey:key } }); }
function triggerPoll(){ vscode.postMessage({ type:'triggerPoll' }); }

function addRepo(){
  var platform = document.getElementById('newPlatform').value;
  var host = document.getElementById('newHost').value.trim();
  var owner = document.getElementById('newOwner').value.trim();
  var repo = document.getElementById('newRepo').value.trim();
  var branch = document.getElementById('newBranch').value.trim() || 'main';
  var token = document.getElementById('newToken').value.trim();
  var mode = document.querySelector('[name="newMode"]:checked') ? document.querySelector('[name="newMode"]:checked').value : 'threshold';
  var threshold = parseInt(document.getElementById('newThreshold').value, 10);
  var errEl = document.getElementById('addRepoError');

  if(!owner || !repo || !token){
    errEl.textContent = 'Owner, repository, and token are required.';
    return;
  }
  errEl.textContent = '';

  vscode.postMessage({
    type: 'addRepo',
    payload: {
      platform: platform,
      host: host || (platform === 'github' ? 'api.github.com' : 'gitlab.com'),
      owner: owner, repo: repo, targetBranch: branch,
      token: token,
      autoMerge: mode === 'auto',
      mergeThreshold: threshold,
      enabled: true
    }
  });

  // Clear form
  document.getElementById('newOwner').value = '';
  document.getElementById('newRepo').value = '';
  document.getElementById('newToken').value = '';
}

function removeRepo(id){
  if(confirm('Remove this repository? Existing PR records will be deleted.'))
    vscode.postMessage({ type:'removeRepo', payload:{ id:id } });
}

function saveSettings(){
  var mode = document.querySelector('[name="settingMode"]:checked');
  vscode.postMessage({
    type: 'updateSettings',
    payload: {
      selectedModel: document.getElementById('settingModel').value,
      pollIntervalSeconds: parseInt(document.getElementById('settingInterval').value, 10) || 60,
      mergeMode: mode ? mode.value : 'threshold',
      defaultThreshold: parseInt(document.getElementById('settingThreshold').value, 10),
      maxDiffLines: parseInt(document.getElementById('settingMaxDiff').value, 10) || 2000
    }
  });
  var saved = document.getElementById('settingsSaved');
  saved.style.display = 'inline';
  setTimeout(function(){ saved.style.display = 'none'; }, 2500);
}

function onPlatformChange(){
  var p = document.getElementById('newPlatform').value;
  document.getElementById('newHost').value = p === 'github' ? 'api.github.com' : 'gitlab.com';
}

function switchTab(name){
  document.querySelectorAll('.tab-btn').forEach(function(b,i){
    var names = ['overview','prs','repos','settings'];
    b.className = 'tab-btn' + (names[i] === name ? ' active' : '');
  });
  document.querySelectorAll('.tab-content').forEach(function(el){
    el.classList.remove('active');
  });
  var el = document.getElementById('tab-' + name);
  if(el) el.classList.add('active');
  if(name === 'settings') vscode.postMessage({ type:'getModels' });
}

// ── helpers ───────────────────────────────────────────────────────────────
function scoreColor(s){ return s >= 80 ? '#4caf50' : s >= 60 ? '#ff9800' : s >= 40 ? '#ff5722' : '#f44336'; }
function statusColor(s){
  var m = { pending_analysis:'#9e9e9e', analyzing:'#2196f3', awaiting_approval:'#ff9800',
    auto_merged:'#4caf50', approved:'#8bc34a', rejected:'#f44336', merge_failed:'#e91e63', closed:'#607d8b', error:'#f44336' };
  return m[s] || '#9e9e9e';
}
function statusLabel(s){
  var m = { pending_analysis:'Pending', analyzing:'Analyzing...', awaiting_approval:'Needs Review',
    auto_merged:'Auto-Merged', approved:'Approved', rejected:'Rejected', merge_failed:'Merge Failed', closed:'Closed', error:'Error' };
  return m[s] || s;
}
function repoById(id){ return (state.repos || []).find(function(r){ return r.id === id; }); }
function esc(s){ if(!s) return ''; return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function showError(msg){ console.error('[PR Monitor]', msg); }

// ── boot ──────────────────────────────────────────────────────────────────
vscode.postMessage({ type:'ready' });
})();
</script>
</body>
</html>`;
}
