// Main app: splash, login, dashboard, project wizard, workspace, pages, resources, settings, build.
const $ = (id) => document.getElementById(id);
const show = (id, on = true) => $(id).classList.toggle('hidden', !on);

const state = {
  user: null,
  catalog: null,
  permTarget: null,
  permDraft: [],
  wizardPerms: [],
  settingsPerms: [],
  pagesView: 'app',
  projects: [],
  project: null,
  page: null,
  assetType: 'DRAWABLE',
  editor: { mode: 'XML', javaFile: null },
  building: false,
};
const wizard = { step: 1, icon: null };
let authMode = 'login';

// ---------- 1. Splash (7 seconds) ----------
function runSplash() {
  return new Promise((resolve) => {
    const bar = $('splash-bar');
    const pct = $('splash-pct');
    const duration = 7000;
    const start = performance.now();

    function tick(now) {
      const p = Math.min(100, Math.floor(((now - start) / duration) * 100));
      bar.style.width = p + '%';
      pct.textContent = p + '%';
      if (p < 100) {
        requestAnimationFrame(tick);
      } else {
        $('splash-screen').style.opacity = '0';
        setTimeout(() => { show('splash-screen', false); resolve(); }, 600);
      }
    }
    requestAnimationFrame(tick);
  });
}

async function bootstrap() {
  await runSplash();
  if (!getToken()) return showView('auth-view');
  try {
    const { user } = await apiRequest('/api/auth/me');
    state.user = user;
    enterDashboard();
  } catch {
    setToken('');
    showView('auth-view');
  }
}

function showView(name) {
  ['auth-view', 'dashboard-view', 'workspace-view'].forEach((id) => show(id, id === name));
}

// ---------- 2. Login / register / reset ----------
function setAuthMode(mode) {
  authMode = mode;
  $('tab-login').classList.toggle('active', mode === 'login');
  $('tab-register').classList.toggle('active', mode === 'register');
  show('auth-name', mode === 'register');
  $('auth-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('auth-error').textContent = '';
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  $('auth-error').textContent = '';
  const body = { email: $('auth-email').value, password: $('auth-password').value };
  if (authMode === 'register') body.fullName = $('auth-name').value;
  try {
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const data = await apiRequest(endpoint, { method: 'POST', body });
    setToken(data.token);
    state.user = data.user;
    $('auth-password').value = '';
    enterDashboard();
  } catch (err) {
    $('auth-error').textContent = err.message;
  }
}

async function forgotPassword() {
  const email = prompt('Enter your account email:');
  if (!email) return;
  const data = await apiRequest('/api/auth/forgot-password', { method: 'POST', body: { email } });
  alert(data.message);
}

async function resetPasswordFlow() {
  const code = prompt('Enter the reset code you received:');
  if (!code) return;
  const password = prompt('Enter a new password (8+ characters):');
  if (!password) return;
  const data = await apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: { token: code.trim(), password },
  });
  alert(data.message);
}

async function logout() {
  try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  setToken('');
  location.reload();
}

// ---------- 3. Dashboard ----------
async function enterDashboard() {
  showView('dashboard-view');
  $('user-badge').textContent = state.user.fullName;
  await loadProjects();
}

async function loadProjects() {
  const { projects } = await apiRequest('/api/projects');
  state.projects = projects;
  renderProjects();
}

function renderProjects() {
  const q = $('search-projects').value.trim().toLowerCase();
  const items = state.projects.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.packageName.toLowerCase().includes(q)
  );
  const list = $('project-list');

  if (!items.length) {
    list.innerHTML = '<p class="muted small">No projects yet. Tap CREATE PROJECT to start.</p>';
    return;
  }

  list.innerHTML = items.map((p) => {
    const id = escapeHtml(p.id);
    const icon = p.hasIcon
      ? `<img class="project-icon" alt="" src="${mediaUrl(`/api/projects/${id}/icon`)}" />`
      : `<div class="project-icon">${escapeHtml(p.name.slice(0, 2).toUpperCase())}</div>`;
    return `
      <div class="project-card glass">
        <div class="project-header">
          ${icon}
          <div class="grow minw0">
            <div class="ellipsis bold">${escapeHtml(p.name)}</div>
            <div class="accent small ellipsis">${escapeHtml(p.packageName)}</div>
            <div class="muted tiny">v${escapeHtml(p.versionName)} • Updated ${new Date(p.updatedAt).toLocaleDateString()}</div>
          </div>
        </div>
        <div class="row gap8">
          <button class="btn btn-primary grow" data-action="open-project" data-id="${id}">OPEN</button>
          <button class="btn btn-danger" data-action="delete-project" data-id="${id}">Delete</button>
        </div>
      </div>`;
  }).join('');
}

async function deleteProject(id) {
  if (!confirm('Permanently delete this project, its files and all its APKs?')) return;
  await apiRequest(`/api/projects/${id}`, { method: 'DELETE' });
  await loadProjects();
}

// ---------- Drawer ----------
function closeDrawer() { show('drawer-backdrop', false); }

// ---------- 4. Create project wizard ----------
function openWizard() {
  wizard.step = 1;
  wizard.icon = null;
  $('wiz-name').value = '';
  $('wiz-pkg').value = 'com.mht.';
  $('wiz-icon-file').value = '';
  $('wiz-icon-preview').classList.add('hidden');
  $('wiz-icon-placeholder').classList.remove('hidden');
  state.wizardPerms = [];
  updatePermCount('wiz-perm-count', 0);
  renderWizard();
  show('wizard-modal', true);
}

function closeWizard() { show('wizard-modal', false); }

function renderWizard() {
  [1, 2, 3].forEach((s) => show(`wizard-step-${s}`, s === wizard.step));
  $('wizard-title').textContent = ['', 'Step 1: Project Name', 'Step 2: Package Name', 'Step 3: App Icon'][wizard.step];
}

function wizardGoto(target) {
  if (target > wizard.step) {
    if (wizard.step === 1 && !$('wiz-name').value.trim()) return alert('Please enter a project name.');
    if (wizard.step === 2) {
      const pkg = $('wiz-pkg').value.trim();
      if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)) {
        return alert('Invalid package name. Example: com.mht.myapp (lowercase, dots only).');
      }
    }
  }
  wizard.step = target;
  renderWizard();
}

function previewWizardIcon(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    e.target.value = '';
    return alert('Icon must be smaller than 5 MB.');
  }
  wizard.icon = file;
  const img = $('wiz-icon-preview');
  img.src = URL.createObjectURL(file);
  img.classList.remove('hidden');
  $('wiz-icon-placeholder').classList.add('hidden');
}

async function submitCreateProject() {
  const fd = new FormData();
  fd.append('name', $('wiz-name').value.trim());
  fd.append('packageName', $('wiz-pkg').value.trim());
  fd.append('permissions', JSON.stringify(state.wizardPerms));
  if (wizard.icon) fd.append('icon', wizard.icon);
  try {
    const { project } = await apiRequest('/api/projects', { method: 'POST', body: fd });
    closeWizard();
    await openProject(project.id);
  } catch (err) {
    alert(err.message);
  }
}

// ---------- 5. Workspace ----------
async function openProject(id) {
  const { project } = await apiRequest(`/api/projects/${id}`);
  state.project = project;
  state.page = project.pages.find((p) => p.fileName === 'main.xml') || project.pages[0];
  showView('workspace-view');
  $('ws-project-name').textContent = project.name;
  selectPage(state.page.id);
}

function exitWorkspace() {
  state.project = null;
  state.page = null;
  enterDashboard();
}

function selectPage(pageId) {
  const page = state.project.pages.find((p) => p.id === pageId);
  if (!page) return;
  state.page = page;
  $('ws-current-page').textContent = page.fileName;
  renderPreview();
}

function renderPreview() {
  renderAndroidPreview($('smartphone-screen'), state.page.content, state.project.resources);
}

async function saveXmlPage(content) {
  const { page } = await apiRequest(`/api/projects/${state.project.id}/pages/${state.page.id}`, {
    method: 'PUT',
    body: { content },
  });
  state.page.content = page.content;
  renderPreview();
}

function toggleOrientation() {
  const frame = $('phone-frame');
  const landscape = frame.classList.toggle('landscape');
  $('preview-orientation').textContent = landscape ? 'LANDSCAPE' : 'PORTRAIT';
}

// Tap an ImageView in the preview to choose an image for it
function onPreviewTap(e) {
  const img = e.target.closest('[data-image-id]');
  if (!img) return;
  assignImage(img.dataset.imageId);
}

async function assignImage(viewId) {
  if (!viewId) return alert('Add android:id="@+id/yourName" to this ImageView in the XML first.');
  const images = state.project.resources.filter((r) => r.type === 'DRAWABLE');
  if (!images.length) return alert('No images yet. Open ⋮ → Image Manager and upload one.');

  const choice = prompt(`Type an image name:\n${images.map((i) => i.resourceName).join(', ')}`);
  if (!choice) return;
  const image = images.find((i) => i.resourceName === choice.trim());
  if (!image) return alert('That image name does not exist.');

  const updated = setImageSourceInXml(state.page.content, viewId, image.resourceName);
  if (!updated) return alert('Could not update this ImageView.');
  await saveXmlPage(updated);
}

// ---------- All pages ----------
function openPagesModal() {
  renderPagesModal();
  show('pages-modal', true);
}

function renderPagesModal() {
  const isApp = state.pagesView === 'app';
  $('seg-app').classList.toggle('active', isApp);
  $('seg-floating').classList.toggle('active', !isApp);
  $('seg-thumb').style.transform = isApp ? 'translateX(0)' : 'translateX(100%)';
  show('pages-list', isApp);
  show('floating-empty', !isApp);
  if (!isApp) show('add-page-form', false);

  const fab = $('add-page-fab');
  fab.disabled = !isApp;
  fab.title = isApp ? 'Add an App page' : 'Floating pages are coming soon';

  if (!isApp) return;
  const pages = state.project.pages.filter((p) => (p.kind || 'app') === 'app');
  $('pages-list').innerHTML = pages.length
    ? pages.map((p, i) => {
        const id = escapeHtml(p.id);
        const current = p.id === state.page.id;
        return `
          <div class="page-card" style="animation-delay:${i * 60}ms">
            <div class="row gap8 minw0 grow">
              <span class="page-dot ${current ? 'on' : ''}"></span>
              <div class="minw0 grow">
                <strong class="${current ? 'accent' : ''} ellipsis">${escapeHtml(p.fileName)}</strong>
                <div class="tiny muted">${p.isEntry ? 'Start page' : 'App page'}</div>
              </div>
            </div>
            <div class="row gap8">
              <button class="btn btn-sm" data-action="open-page" data-id="${id}">Open</button>
              ${p.isEntry ? '' : `<button class="btn btn-sm btn-danger" data-action="delete-page" data-id="${id}">Del</button>`}
            </div>
          </div>`;
      }).join('')
    : '<div class="empty-card"><div class="muted">No pages yet. Tap + to add one.</div></div>';
}

function setPagesView(view) {
  state.pagesView = view;
  renderPagesModal();
}

function togglePageForm() {
  if (state.pagesView !== 'app') return;
  const form = $('add-page-form');
  form.classList.toggle('hidden');
  if (!form.classList.contains('hidden')) $('new-page-name').focus();
}

async function addPage() {
  const input = $('new-page-name');
  const name = input.value.trim();
  if (!name) return alert('Type a page name first (example: home).');
  const { page, javaFile } = await apiRequest(`/api/projects/${state.project.id}/pages`, {
    method: 'POST',
    body: { fileName: name },
  });
  state.project.pages.push(page);
  state.project.javaFiles.push(javaFile);
  input.value = '';
  renderPagesModal();
}

async function deletePage(id) {
  if (!confirm('Delete this page and its Java Activity?')) return;
  const page = state.project.pages.find((p) => p.id === id);
  if (!page) return;
  await apiRequest(`/api/projects/${state.project.id}/pages/${id}`, { method: 'DELETE' });
  state.project.pages = state.project.pages.filter((p) => p.id !== id);
  state.project.javaFiles = state.project.javaFiles.filter((j) => j.linkedXml !== page.fileName);
  if (state.page.id === id) selectPage(state.project.pages[0].id);
  renderPagesModal();
}

// ---------- Resources (images & sounds) ----------
function openAssetsModal() {
  show('assets-modal', true);
  setAssetTab(state.assetType);
}

function setAssetTab(type) {
  state.assetType = type;
  document.querySelectorAll('[data-action="asset-tab"]').forEach((b) => {
    b.classList.toggle('active', b.dataset.type === type);
  });
  $('asset-file-input').accept = type === 'DRAWABLE' ? 'image/png,image/jpeg,image/webp' : 'audio/mpeg,audio/wav,audio/ogg';
  $('asset-hint').textContent = type === 'DRAWABLE'
    ? 'Images (PNG, JPG, WEBP). In XML use @drawable/name'
    : 'Sounds (MP3, WAV, OGG). In Java use R.raw.name';
  renderAssets();
}

function renderAssets() {
  const items = state.project.resources.filter((r) => r.type === state.assetType);
  $('asset-list').innerHTML = items.length
    ? items.map((r) => {
        const id = escapeHtml(r.id);
        const ref = r.type === 'DRAWABLE' ? `@drawable/${r.resourceName}` : `R.raw.${r.resourceName}`;
        const player = r.type === 'RAW'
          ? `<audio controls preload="none" class="audio" src="${mediaUrl(`/api/resources/${id}/stream`)}"></audio>`
          : '';
        return `
          <div class="glass list-row">
            <div class="grow minw0">
              <strong class="ellipsis">${escapeHtml(r.resourceName)}${escapeHtml(r.originalExt)}</strong>
              <div class="accent tiny">${escapeHtml(ref)}</div>
              ${player}
            </div>
            <button class="btn btn-sm btn-danger" data-action="delete-resource" data-id="${id}">Del</button>
          </div>`;
      }).join('')
    : '<p class="muted small">Nothing uploaded yet.</p>';
}

async function uploadResource() {
  const name = $('asset-res-name').value.trim().toLowerCase();
  const file = $('asset-file-input').files[0];
  if (!name || !file) return alert('Please type a name and choose a file.');

  const fd = new FormData();
  fd.append('type', state.assetType);
  fd.append('resourceName', name);
  fd.append('file', file);

  const { resource } = await apiRequest(`/api/projects/${state.project.id}/resources`, { method: 'POST', body: fd });
  state.project.resources = state.project.resources
    .filter((r) => !(r.type === resource.type && r.resourceName === resource.resourceName))
    .concat(resource);
  $('asset-res-name').value = '';
  $('asset-file-input').value = '';
  renderAssets();
  renderPreview();
}

async function deleteResource(id) {
  if (!confirm('Delete this file?')) return;
  await apiRequest(`/api/projects/${state.project.id}/resources/${id}`, { method: 'DELETE' });
  state.project.resources = state.project.resources.filter((r) => r.id !== id);
  renderAssets();
  renderPreview();
}

// ---------- Project settings ----------
function openSettings() {
  const p = state.project;
  $('set-name').value = p.name;
  $('set-pkg').value = p.packageName;
  $('set-vname').value = p.versionName;
  $('set-vcode').value = p.versionCode;
  $('set-minsdk').value = p.minSdk;
  $('set-targetsdk').value = p.targetSdk;
  state.settingsPerms = [...(p.permissions || [])];
  updatePermCount('set-perm-count', state.settingsPerms.length);
  $('settings-msg').textContent = '';
  show('settings-modal', true);
}

async function saveSettings() {
  const body = {
    name: $('set-name').value.trim(),
    packageName: $('set-pkg').value.trim(),
    versionName: $('set-vname').value.trim(),
    versionCode: Number($('set-vcode').value),
    minSdk: Number($('set-minsdk').value),
    targetSdk: Number($('set-targetsdk').value),
    permissions: state.settingsPerms,
  };
  try {
    const { project } = await apiRequest(`/api/projects/${state.project.id}`, { method: 'PATCH', body });
    Object.assign(state.project, project);
    $('ws-project-name').textContent = state.project.name;
    $('settings-msg').textContent = '';
    show('settings-modal', false);
  } catch (err) {
    $('settings-msg').textContent = err.message;
  }
}

// ---------- Permissions picker (✔ shows what is selected) ----------
async function loadPermissionCatalog() {
  if (!state.catalog) {
    const { permissions } = await apiRequest('/api/projects/catalog/permissions');
    state.catalog = permissions;
  }
  return state.catalog;
}

function permLabel(name) {
  return name
    .replace('android.permission.', '')
    .split('_')
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

function updatePermCount(id, n) {
  $(id).textContent = n ? `${n} selected` : 'none selected';
}

async function openPermissionPicker(target) {
  state.permTarget = target;
  const current = target === 'wizard' ? state.wizardPerms
    : target === 'project' ? (state.project.permissions || [])
    : state.settingsPerms;
  state.permDraft = [...current];
  $('perm-search').value = '';
  show('perm-modal', true);
  try {
    await loadPermissionCatalog();
  } catch (err) {
    show('perm-modal', false);
    alert(err.message);
    return;
  }
  renderPermList();
}

function renderPermList() {
  const q = $('perm-search').value.trim().toLowerCase();
  const all = state.catalog || [];
  const shown = all.filter((n) => !q || n.toLowerCase().includes(q) || permLabel(n).toLowerCase().includes(q));
  $('perm-list').innerHTML = shown.length
    ? shown.map((n, i) => {
        const on = state.permDraft.includes(n);
        return `
          <button class="perm-row ${on ? 'on' : ''}" style="animation-delay:${Math.min(i, 20) * 18}ms" data-action="perm-toggle" data-name="${escapeHtml(n)}">
            <span class="perm-check">${on ? '✔' : ''}</span>
            <span class="perm-text">
              <strong>${escapeHtml(permLabel(n))}</strong>
              <small>${escapeHtml(n.replace('android.permission.', ''))}</small>
            </span>
          </button>`;
      }).join('')
    : '<div class="muted center mt16">No permission matches your search.</div>';
  $('perm-selected').textContent = state.permDraft.length;
  $('perm-total').textContent = all.length;
}

function togglePermission(name) {
  const i = state.permDraft.indexOf(name);
  if (i === -1) state.permDraft.push(name);
  else state.permDraft.splice(i, 1);
  renderPermList();
}

async function donePermissions() {
  if (state.permTarget === 'project') {
    // Inside a project: save straight away
    const { project } = await apiRequest(`/api/projects/${state.project.id}`, {
      method: 'PATCH',
      body: { permissions: state.permDraft },
    });
    state.project.permissions = project.permissions;
    show('perm-modal', false);
    return;
  }
  if (state.permTarget === 'wizard') {
    state.wizardPerms = [...state.permDraft];
    updatePermCount('wiz-perm-count', state.wizardPerms.length);
  } else {
    state.settingsPerms = [...state.permDraft];
    updatePermCount('set-perm-count', state.settingsPerms.length);
  }
  show('perm-modal', false);
}

function cancelPermissions() {
  show('perm-modal', false);
}

function clearPermissions() {
  state.permDraft = [];
  renderPermList();
}

// ---------- 6. Real APK build with live progress ----------
function appendTerminal(text) {
  const term = $('build-terminal');
  term.textContent += text;
  term.scrollTop = term.scrollHeight;
}

async function startBuild() {
  if (state.building) {
    // A build is already running (the dialog was closed). Show it again instead of ignoring the tap.
    show('build-modal', true);
    return;
  }
  state.building = true;
  show('build-modal', true);
  show('apk-download-card', false);
  $('build-terminal').textContent = '';
  $('build-stage').textContent = 'Connecting to build server...';
  $('build-stage').style.color = '';
  $('build-progress-bar').style.width = '3%';
  $('build-percent').textContent = '3%';
  show('build-error', false);
  $('build-error-text').textContent = '';
  appendTerminal('> Connecting...\n');

  let finished = false;
  try {
    await streamBuild(state.project.id, (evt) => {
      if (evt.stage) $('build-stage').textContent = evt.stage;
      if (typeof evt.percent === 'number') {
        $('build-progress-bar').style.width = evt.percent + '%';
        $('build-percent').textContent = evt.percent + '%';
      }
      if (evt.log) appendTerminal(`> ${evt.log}\n`);

      if (evt.status === 'SUCCESS') {
        finished = true;
        const kb = (evt.apkSize / 1024).toFixed(1);
        $('apk-meta').textContent = `${state.project.name} (${state.project.packageName}) • ${kb} KB`;
        const btn = $('apk-download-btn');
        btn.dataset.buildId = evt.buildId;
        btn.dataset.filename = `${state.project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_v${state.project.versionName}.apk`;
        show('apk-download-card', true);
      } else if (evt.status === 'FAILED') {
        finished = true;
        $('build-stage').textContent = 'Build failed';
        $('build-stage').style.color = 'var(--danger)';
        $('build-error-text').textContent = evt.error || 'Unknown error';
        show('build-error', true);
        appendTerminal(`\nERROR:\n${evt.error}\n`);
      }
    });
    if (!finished) {
      $('build-stage').textContent = 'Build stopped unexpectedly';
      $('build-error-text').textContent = 'The connection to the server closed before the build finished. Open the build again, or check the Render logs.';
      show('build-error', true);
      $('build-stage').style.color = 'var(--danger)';
      appendTerminal('\nThe connection closed before the build finished. Check the build history and try again.\n');
    }
  } catch (err) {
    $('build-stage').textContent = 'Build could not start';
    $('build-stage').style.color = 'var(--danger)';
    $('build-error-text').textContent = err.message;
    show('build-error', true);
    appendTerminal(`\nERROR: ${err.message}\n`);
  } finally {
    state.building = false;
  }
}

async function downloadApk(buildId, filename) {
  await downloadFile(`/api/builds/${buildId}/download`, filename);
}

// ---------- Actions (no inline onclick: keeps the strict security policy working) ----------
const ACTIONS = {
  'logout': () => logout(),
  'about': () => {
    show('drawer-backdrop', false);
    alert('MHT APK BUILDER PRO\nBuild real Android APKs from your phone.');
  },
  'rotate': toggleOrientation,
  'open-perm-project': () => openPermissionPicker('project'),
  'set-pages-view': (el) => setPagesView(el.dataset.view),
  'toggle-page-form': togglePageForm,
  'open-perm-wizard': () => openPermissionPicker('wizard'),
  'open-perm-settings': () => openPermissionPicker('settings'),
  'perm-toggle': (el) => togglePermission(el.dataset.name),
  'perm-done': donePermissions,
  'perm-cancel': cancelPermissions,
  'perm-clear': clearPermissions,
  'auth-mode': (el) => setAuthMode(el.dataset.mode),
  'forgot-password': forgotPassword,
  'reset-password': resetPasswordFlow,
  'open-drawer': () => show('drawer-backdrop', true),
  'close-drawer': (el, e) => { if (e.target === el) closeDrawer(); },
  'close-drawer-item': () => { closeDrawer(); if (state.project) exitWorkspace(); },
  about: () => { closeDrawer(); alert('MHT APK BUILDER PRO v2.0 — Real Android Gradle build engine'); },
  logout,
  'create-project': openWizard,
  'wiz-close': closeWizard,
  'wiz-next': (el) => wizardGoto(Number(el.dataset.step)),
  'wiz-submit': submitCreateProject,
  'open-project': (el) => openProject(el.dataset.id),
  'delete-project': (el) => deleteProject(el.dataset.id),
  'exit-workspace': exitWorkspace,
  'open-pages': openPagesModal,
  'close-pages': () => show('pages-modal', false),
  'open-page': (el) => { selectPage(el.dataset.id); show('pages-modal', false); },
  'delete-page': (el) => deletePage(el.dataset.id),
  'add-page': addPage,
  'edit-xml': () => openEditor('XML'),
  'edit-java': () => openEditor('JAVA'),
  rotate: toggleOrientation,
  'editor-format': formatEditor,
  'editor-save': saveEditor,
  'editor-close': closeEditor,
  'open-assets': openAssetsModal,
  'close-assets': () => show('assets-modal', false),
  'asset-tab': (el) => setAssetTab(el.dataset.type),
  'upload-resource': uploadResource,
  'delete-resource': (el) => deleteResource(el.dataset.id),
  'open-settings': openSettings,
  'save-settings': saveSettings,
  'close-settings': () => show('settings-modal', false),
  'start-build': startBuild,
  'close-build': () => show('build-modal', false),
  'download-apk': (el) => downloadApk(el.dataset.buildId, el.dataset.filename),
};

function init() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = ACTIONS[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    Promise.resolve(fn(el, e)).catch((err) => alert(err.message));
  });

  $('auth-form').addEventListener('submit', handleAuthSubmit);
  $('search-projects').addEventListener('input', renderProjects);
  $('wiz-icon-file').addEventListener('change', previewWizardIcon);
  $('perm-search').addEventListener('input', renderPermList);
  $('smartphone-screen').addEventListener('click', onPreviewTap);
  $('new-page-name').addEventListener('keydown', (e) => { if (e.key === 'Enter') addPage().catch((err) => alert(err.message)); });

  // Session expired (token rejected by the server)
  document.addEventListener('mht:session-expired', () => {
    setToken('');
    state.user = null;
    document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
    showView('auth-view');
    $('auth-error').textContent = 'Your session has expired. Please log in again.';
  });

  setupEditor();
  bootstrap();
}

document.addEventListener('DOMContentLoaded', init);
