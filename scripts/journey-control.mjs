// Only tracked fixture files and installed dependencies cross into the disposable home.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { copyTrackedSource } from "./lib/private-source.mjs";
import {
  privateProcessEnvironment,
  privateProcessSpec,
} from "./lib/private-process-boundary.mjs";

const root = fs.mkdtempSync("/tmp/tf-journey-");
try {
  const repo = fs.realpathSync(".");
  const cwd = copyTrackedSource(repo, path.join(root, "fixture"));
  const env = {
    ...privateProcessEnvironment(root),
    TF_PRIVATE_PROCESS_ROOT: root,
    TF_PRIVATE_TMP: root,
  };
  if (process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE)
    env.TF_PRIVATE_CHROMIUM_EXECUTABLE =
      process.env.TF_PRIVATE_CHROMIUM_EXECUTABLE;
  const spec = privateProcessSpec(
    process.execPath,
    ["scripts/scenario-check.mjs"],
    { root, cwd, env },
  );
  const at = spec.args.indexOf("--chdir");
  if (at < 0) throw Error("Missing private process boundary");
  const dependencies = path.join(repo, "node_modules");
  if (fs.realpathSync(dependencies) !== dependencies)
    throw Error("Expected local dependencies");
  spec.args.splice(at, 0, "--ro-bind", dependencies, dependencies);
  const result = spawnSync(spec.command, spec.args, spec.options);
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
