// Every read and write to Firestore for projects, pages, Java files, resources and builds.
//
// Layout in Firestore:
//   users/{sha256 of email}                 account data
//   projects/{projectId}                    project settings
//   projects/{projectId}/pages/{fileName}   XML pages
//   projects/{projectId}/javaFiles/{Class}  Java Activities
//   resources/{id}                          images and sounds (top level, has projectId + userId)
//   builds/{id}                             build history (top level, has projectId + userId)
const crypto = require('crypto');
const { db } = require('./db');

const USERS = 'users';
const PROJECTS = 'projects';
const RESOURCES = 'resources';
const BUILDS = 'builds';
const PAGES = 'pages';
const JAVA_FILES = 'javaFiles';

// Firestore ids cannot be empty, contain "/", or be "." / "..". Blocks bad URLs early.
function isSafeId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 200 && !id.includes('/') && id !== '.' && id !== '..';
}

function newId() {
  return crypto.randomUUID();
}

function toMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return new Date(value).getTime() || 0;
}

function fromDoc(doc) {
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

function projectRef(projectId) {
  return db.collection(PROJECTS).doc(projectId);
}

function subRef(projectId, sub, id) {
  return projectRef(projectId).collection(sub).doc(id);
}

async function getDoc(collection, id) {
  if (!isSafeId(id)) return null;
  return fromDoc(await db.collection(collection).doc(id).get());
}

async function getProject(projectId) {
  return getDoc(PROJECTS, projectId);
}

async function getSub(projectId, sub, id) {
  if (!isSafeId(projectId) || !isSafeId(id)) return null;
  return fromDoc(await subRef(projectId, sub, id).get());
}

async function listSub(projectId, sub) {
  const snap = await projectRef(projectId).collection(sub).get();
  return snap.docs.map(fromDoc);
}

async function listResources(projectId) {
  const snap = await db.collection(RESOURCES).where('projectId', '==', projectId).get();
  return snap.docs.map(fromDoc);
}

async function listBuilds(projectId, limit) {
  const snap = await db.collection(BUILDS).where('projectId', '==', projectId).get();
  return snap.docs
    .map(fromDoc)
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
    .slice(0, limit);
}

async function listProjectsForUser(userId) {
  const snap = await db.collection(PROJECTS).where('userId', '==', userId).get();
  return snap.docs
    .map(fromDoc)
    .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
}

// Loads a project with all its pages, Java files, resources and recent builds.
async function loadProjectFull(projectId, { buildLimit = 10 } = {}) {
  const project = await getProject(projectId);
  if (!project) return null;
  const [pages, javaFiles, resources, builds] = await Promise.all([
    listSub(projectId, PAGES),
    listSub(projectId, JAVA_FILES),
    listResources(projectId),
    listBuilds(projectId, buildLimit),
  ]);
  return {
    ...project,
    pages: pages.sort((a, b) => a.fileName.localeCompare(b.fileName)),
    javaFiles: javaFiles.sort((a, b) => a.className.localeCompare(b.className)),
    resources: resources.sort((a, b) => a.resourceName.localeCompare(b.resourceName)),
    builds,
  };
}

async function touchProject(projectId) {
  await projectRef(projectId).update({ updatedAt: new Date() });
}

// Firestore batches hold at most 500 writes.
async function deleteRefs(refs) {
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + 400)) batch.delete(ref);
    await batch.commit();
  }
}

// Removes a project with its pages, Java files, resources and builds. Files on disk are removed by the caller.
async function deleteProjectTree(projectId) {
  const pRef = projectRef(projectId);
  const [pages, javaFiles, resources, builds] = await Promise.all([
    pRef.collection(PAGES).get(),
    pRef.collection(JAVA_FILES).get(),
    db.collection(RESOURCES).where('projectId', '==', projectId).get(),
    db.collection(BUILDS).where('projectId', '==', projectId).get(),
  ]);
  const refs = [...pages.docs, ...javaFiles.docs, ...resources.docs, ...builds.docs].map((d) => d.ref);
  refs.push(pRef);
  await deleteRefs(refs);
}

module.exports = {
  USERS,
  PROJECTS,
  RESOURCES,
  BUILDS,
  PAGES,
  JAVA_FILES,
  isSafeId,
  newId,
  toMillis,
  projectRef,
  subRef,
  getDoc,
  getProject,
  getSub,
  listSub,
  listResources,
  listBuilds,
  listProjectsForUser,
  loadProjectFull,
  touchProject,
  deleteProjectTree,
};
