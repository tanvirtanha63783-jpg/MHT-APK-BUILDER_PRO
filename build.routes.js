// Build endpoints: live progress (SSE), build history, status and authenticated APK download.
const express = require('express');
const fs = require('fs');
const store = require('./store');
const { db } = require('./db');
const { AppError } = require('./errors');
const { requireAuth } = require('./auth.middleware');
const { requireOwnedProject, requireOwnedBuild } = require('./ownership');
const { publicBuild } = require('./serializers');
const { runBuild, isProjectBusy } = require('./gradleRunner');

const router = express.Router();

// GET /api/projects/:id/builds  (history)
router.get('/projects/:id/builds', requireAuth, async (req, res) => {
  const project = await requireOwnedProject(req.params.id, req.user.id);
  const builds = await store.listBuilds(project.id, 20);
  res.json({ builds: builds.map(publicBuild) });
});

// GET /api/projects/:id/build-stream  (Server-Sent Events: live progress)
router.get('/projects/:id/build-stream', requireAuth, async (req, res) => {
  await requireOwnedProject(req.params.id, req.user.id);
  const project = await store.loadProjectFull(req.params.id, { buildLimit: 0 });
  if (isProjectBusy(project.id)) {
    throw new AppError(409, 'A build is already running for this project. Please wait for it to finish.');
  }

  const buildId = store.newId();
  await db.collection(store.BUILDS).doc(buildId).set({
    projectId: project.id,
    userId: req.user.id,
    status: 'QUEUED',
    apkPath: null,
    apkSize: null,
    errorOutput: null,
    createdAt: new Date(),
  });

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  let closed = false;
  // Use the RESPONSE close event: the request 'close' fires too early for GET requests.
  res.on('close', () => { closed = true; });

  const send = (payload) => {
    if (!closed) res.write(`data: ${JSON.stringify({ ...payload, buildId })}\n\n`);
  };
  // Heartbeat keeps Render / proxies from closing an idle connection during long Gradle runs
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, 15000);

  try {
    await runBuild({ project, buildId, emit: send });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
});

// GET /api/builds/:buildId  (status, used after a page reload)
router.get('/builds/:buildId', requireAuth, async (req, res) => {
  const build = await requireOwnedBuild(req.params.buildId, req.user.id);
  res.json({ build: publicBuild(build) });
});

// GET /api/builds/:buildId/download  (only the owner can download)
router.get('/builds/:buildId/download', requireAuth, async (req, res) => {
  const build = await requireOwnedBuild(req.params.buildId, req.user.id);
  if (build.status !== 'SUCCESS' || !build.apkPath || !fs.existsSync(build.apkPath)) {
    throw new AppError(404, 'This APK is not available.');
  }
  const safeName = build.project.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  const version = build.project.versionName.replace(/[^A-Za-z0-9._-]/g, '_');
  res.download(build.apkPath, `${safeName}_v${version}.apk`);
});

module.exports = router;
