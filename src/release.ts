import { confirm, isCancel, select, text } from "@clack/prompts";
import { isValid } from "verkit";
import colors from "picocolors";
import {
  args,
  getPackageInfo,
  getVersionChoices,
  isDryRun,
  run,
  runIfNotDry,
  step,
  updateVersion,
} from "./utils.ts";
import type { release as def } from "./types.d.ts";
import { publint } from "publint";
import { formatMessage } from "publint/utils";

export const release: typeof def = async ({
  org = "vitejs",
  repo,
  packages,
  logChangelog,
  generateChangelog,
  toTag,
  getPkgDir,
}) => {
  const selectedPkg =
    packages.length > 1
      ? await select({
          message: "Select package",
          options: packages.map((value) => ({ value })),
        })
      : packages[0];

  if (isCancel(selectedPkg) || !selectedPkg) return;

  await logChangelog(selectedPkg);

  const { pkg, pkgPath, pkgDir } = getPackageInfo(selectedPkg, getPkgDir);

  const { messages } = await publint({ pkgDir });

  if (messages.length) {
    for (const message of messages) console.log(formatMessage(message, pkg));
    const proceed = await confirm({
      message: `${messages.length} messages from publint. Continue anyway?`,
      initialValue: false,
    });
    if (proceed !== true) process.exit(1);
  }

  const releaseType = await select({
    message: "Select release type",
    options: getVersionChoices(pkg.version),
  });
  if (isCancel(releaseType)) return;

  const targetVersion =
    releaseType === "custom"
      ? await text({
          message: "Input custom version",
          placeholder: pkg.version,
          defaultValue: pkg.version,
        })
      : releaseType;
  if (isCancel(targetVersion)) return;

  if (!targetVersion || !isValid(targetVersion)) {
    throw new Error(`invalid target version: ${targetVersion}`);
  }

  const tag = toTag(selectedPkg, targetVersion);

  if (targetVersion.includes("beta") && !args.tag) {
    args.tag = "beta";
  }
  if (targetVersion.includes("alpha") && !args.tag) {
    args.tag = "alpha";
  }

  const confirmed = await confirm({
    message: `Releasing ${colors.yellow(tag)} Confirm?`,
    initialValue: false,
  });

  if (confirmed !== true) return;

  step("\nUpdating package version...");
  updateVersion(pkgPath, targetVersion);
  await generateChangelog(selectedPkg, targetVersion);

  const { stdout } = await run("git", ["diff"], {
    nodeOptions: { stdio: "pipe" },
  });
  if (stdout) {
    step("\nCommitting changes...");
    await runIfNotDry("git", ["add", "-A"]);
    await runIfNotDry("git", ["commit", "-m", `release: ${tag}`]);
    await runIfNotDry("git", ["tag", "-a", "-m", tag, tag]);
  } else {
    console.log("No changes to commit.");
    return;
  }

  step("\nPushing to GitHub...");
  await runIfNotDry("git", ["push", "origin", `refs/tags/${tag}`]);
  await runIfNotDry("git", ["push"]);

  if (isDryRun) {
    console.log(`\nDry run finished - run git diff to see package changes.`);
  } else {
    console.log(
      colors.green(
        `
Pushed, publishing should starts shortly on CI.
https://github.com/${org}/${repo}/actions/workflows/publish.yml`,
      ),
    );
  }

  console.log();
};
