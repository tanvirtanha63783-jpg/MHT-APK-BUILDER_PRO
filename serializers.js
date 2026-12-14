// Hides server-only fields (file paths, owner ids) and turns Firestore dates into normal text.
function toIso(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return value;
}

function publicProject(p) {
  return {
    id: p.id,
    name: p.name,
    packageName: p.packageName,
    versionCode: p.versionCode,
    versionName: p.versionName,
    minSdk: p.minSdk,
    targetSdk: p.targetSdk,
    createdAt: toIso(p.createdAt),
    updatedAt: toIso(p.updatedAt),
    hasIcon: Boolean(p.iconPath),
    permissions: p.permissions || [],
  };
}

function publicPage(p) {
  return {
    id: p.id,
    fileName: p.fileName,
    content: p.content,
    isEntry: Boolean(p.isEntry),
    kind: p.kind || 'app',
    updatedAt: toIso(p.updatedAt),
  };
}

function publicJavaFile(j) {
  return {
    id: j.id,
    className: j.className,
    linkedXml: j.linkedXml,
    content: j.content,
    updatedAt: toIso(j.updatedAt),
  };
}

function publicResource(r) {
  return {
    id: r.id,
    type: r.type,
    resourceName: r.resourceName,
    originalName: r.originalName || '',
    originalExt: r.originalExt,
    fileSize: r.fileSize,
    createdAt: toIso(r.createdAt),
  };
}

function publicBuild(b) {
  return {
    id: b.id,
    projectId: b.projectId,
    status: b.status,
    apkSize: b.apkSize ?? null,
    errorOutput: b.errorOutput ?? null,
    createdAt: toIso(b.createdAt),
  };
}

function publicProjectDetail(project) {
  return {
    ...publicProject(project),
    pages: (project.pages || []).map(publicPage),
    javaFiles: (project.javaFiles || []).map(publicJavaFile),
    resources: (project.resources || []).map(publicResource),
    builds: (project.builds || []).map(publicBuild),
  };
}

module.exports = {
  publicProject,
  publicPage,
  publicJavaFile,
  publicResource,
  publicBuild,
  publicProjectDetail,
};
