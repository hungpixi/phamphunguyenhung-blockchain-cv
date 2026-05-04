import fs from "node:fs";

const envPath = "D:/code/agents-agency/deploy/dokploy.env";
const envText = fs.readFileSync(envPath, "utf8");
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);

const base = env.DOKPLOY_BASE_URL;
const key = env.DOKPLOY_API_KEY;

if (!base || !key || key.includes("<")) {
  throw new Error("Missing Dokploy base URL or API key");
}

const headers = {
  "content-type": "application/json",
  accept: "application/json",
  "x-api-key": key,
};

async function api(path, body) {
  const response = await fetch(`${base}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const message = typeof data === "string" ? data : JSON.stringify(data);
    throw new Error(`${path} ${response.status}: ${message.slice(0, 500)}`);
  }
  return data;
}

function asArray(value) {
  return Array.isArray(value)
    ? value
    : value?.data || value?.projects || value?.environments || value?.applications || [];
}

function entityId(value) {
  return value?.projectId || value?.environmentId || value?.applicationId || value?.domainId || value?.id;
}

async function tryPost(route, bodies) {
  const errors = [];
  for (const body of bodies) {
    try {
      return await api(route, body);
    } catch (error) {
      errors.push(`${route}: ${error.message.split("\n")[0]}`);
    }
  }
  throw new Error(errors.join(" | "));
}

const projectName = "blockchain-cv";
const environmentName = "production";
const appName = "blockchain-cv";
const domain = "blockchain.phamphunguyenhung.com";
const repo = "https://github.com/hungpixi/phamphunguyenhung-blockchain-cv.git";

const projects = asArray(await api("project.all"));
let project = projects.find((item) => item.name === projectName);
if (!project) {
  await api("project.create", { name: projectName, description: "Blockchain CV static site" });
  project = asArray(await api("project.all")).find((item) => item.name === projectName);
}
const projectId = entityId(project);
if (!projectId) throw new Error("Could not resolve project id");

const environments = project.environments?.length
  ? project.environments
  : asArray(await api(`environment.byProjectId?projectId=${encodeURIComponent(projectId)}`));
let environment = environments.find((item) => item.name === environmentName);
if (!environment) {
  await api("environment.create", { name: environmentName, projectId });
  const refreshed = asArray(await api("project.all")).find((item) => item.projectId === projectId);
  environment = refreshed?.environments?.find((item) => item.name === environmentName);
}
const environmentId = entityId(environment);
if (!environmentId) throw new Error("Could not resolve environment id");

let refreshedProject = asArray(await api("project.all")).find((item) => item.projectId === projectId);
const applications = [
  ...(refreshedProject?.environments || []).flatMap((item) => item.applications || []),
  ...asArray(await api("application.search")),
];
let application = applications.find(
  (item) =>
    (item.name === appName || item.appName === appName) &&
    (item.environmentId === environmentId || item.environment?.environmentId === environmentId || true),
);
if (!application) {
  await api("application.create", { name: appName, appName, environmentId });
  refreshedProject = asArray(await api("project.all")).find((item) => item.projectId === projectId);
  application = (refreshedProject?.environments || [])
    .flatMap((item) => item.applications || [])
    .find((item) => item.name === appName || item.appName === appName);
}
const applicationId = entityId(application);
if (!applicationId) throw new Error("Could not resolve application id");

await tryPost("application.saveGitProvider", [
  { applicationId, customGitUrl: repo, customGitBranch: "master", customGitBuildPath: "/", watchPaths: [] },
  { applicationId, gitProvider: "custom", customGitUrl: repo, customGitBranch: "master", customGitBuildPath: "/", watchPaths: [] },
  { applicationId, repository: repo, branch: "master", buildPath: "/", gitProvider: "custom" },
]);

await tryPost("application.saveBuildType", [
  {
    applicationId,
    buildType: "dockerfile",
    dockerfile: "Dockerfile",
    dockerContextPath: "/",
    dockerBuildStage: "",
    herokuVersion: "",
    railpackVersion: "",
  },
  {
    applicationId,
    buildType: "dockerfile",
    dockerfile: "./Dockerfile",
    dockerContextPath: "/",
    dockerBuildStage: "",
    herokuVersion: "",
    railpackVersion: "",
  },
]);

await api("application.saveEnvironment", {
  applicationId,
  env: "",
  buildArgs: "",
  buildSecrets: "",
  createEnvFile: false,
});

let domains = [];
try {
  domains = asArray(await api(`domain.byApplicationId?applicationId=${encodeURIComponent(applicationId)}`));
} catch {
  domains = [];
}

const existingDomain = domains.find((item) => item.host === domain || item.domain === domain);
if (!existingDomain) {
  await tryPost("domain.create", [
    { host: domain, port: 80, https: true, certificateType: "letsencrypt", applicationId, domainType: "application" },
    { host: domain, port: 80, https: true, certificateType: "letsencrypt", serviceType: "application", applicationId },
    { domain, host: domain, port: 80, https: true, applicationId, domainType: "application" },
  ]);
}

await api("application.deploy", { applicationId });

console.log(JSON.stringify({ projectName, projectId, environmentId, applicationId, domain, deployed: true }, null, 2));
