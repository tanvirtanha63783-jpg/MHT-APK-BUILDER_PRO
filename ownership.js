// Every lookup checks the logged-in user, so users can never touch another user's data.
const store = require('./store');
const { AppError } = require('./errors');

async function requireOwnedProject(projectId, userId) {
  const project = await store.getProject(projectId);
  if (!project || project.userId !== userId) throw new AppError(404, 'Project not found.');
  return project;
}

async function requireOwnedPage(projectId, pageId, userId) {
  await requireOwnedProject(projectId, userId);
  const page = await store.getSub(projectId, store.PAGES, pageId);
  if (!page) throw new AppError(404, 'Page not found.');
  return page;
}

async function requireOwnedJavaFile(projectId, javaId, userId) {
  await requireOwnedProject(projectId, userId);
  const file = await store.getSub(projectId, store.JAVA_FILES, javaId);
  if (!file) throw new AppError(404, 'Java file not found.');
  return file;
}

async function requireOwnedResource(projectId, resourceId, userId) {
  await requireOwnedProject(projectId, userId);
  const resource = await store.getDoc(store.RESOURCES, resourceId);
  if (!resource || resource.projectId !== projectId || resource.userId !== userId) {
    throw new AppError(404, 'Resource not found.');
  }
  return resource;
}

async function requireOwnedBuild(buildId, userId) {
  const build = await store.getDoc(store.BUILDS, buildId);
  if (!build || build.userId !== userId) throw new AppError(404, 'Build not found.');
  const project = await store.getProject(build.projectId);
  return {
    ...build,
    project: {
      id: build.projectId,
      name: project ? project.name : 'MHT_APK',
      versionName: project ? project.versionName : '1.0',
    },
  };
}

module.exports = {
  requireOwnedProject,
  requireOwnedPage,
  requireOwnedJavaFile,
  requireOwnedResource,
  requireOwnedBuild,
};
