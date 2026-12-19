const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { CliInstaller, isPoemCliTarget } = require("./cli-install.cjs");

test("CliInstaller はシンボリックリンクの作成・更新・削除と競合保護を行う", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-cli-install-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const appA = path.join(dir, "PoemA.app", "Contents", "Resources", "bin", "poem");
  const appB = path.join(dir, "PoemB.app", "Contents", "Resources", "bin", "poem");
  await fs.mkdir(path.dirname(appA), { recursive: true });
  await fs.mkdir(path.dirname(appB), { recursive: true });
  await fs.writeFile(appA, "#!/bin/sh\n", "utf8");
  await fs.writeFile(appB, "#!/bin/sh\n", "utf8");

  const target = path.join(dir, "bin", "poem");
  const installerA = new CliInstaller({ sourcePath: appA, targetPath: target, platform: "darwin" });

  // 初期状態は未インストール
  assert.equal((await installerA.status()).state, "not-installed");

  // インストール → installed
  const installed = await installerA.install();
  assert.equal(installed.state, "installed");
  assert.equal(installed.installed, true);
  assert.equal(await fs.readlink(target), appA);

  // 別アプリ B から見ると other-poem → B で install すると差し替わる
  const installerB = new CliInstaller({ sourcePath: appB, targetPath: target, platform: "darwin" });
  assert.equal((await installerB.status()).state, "other-poem");
  const switched = await installerB.install();
  assert.equal(switched.state, "installed");
  assert.equal(await fs.readlink(target), appB);

  // アンインストール → not-installed
  const removed = await installerB.uninstall();
  assert.equal(removed.state, "not-installed");
  assert.equal(removed.installed, false);

  // 通常の別ファイルがある場合は conflict になり上書きも削除も拒否する
  await fs.writeFile(target, "other binary", "utf8");
  assert.equal((await installerA.status()).state, "conflict");
  await assert.rejects(() => installerA.install(), /別のファイルが存在/);
  await assert.rejects(() => installerA.uninstall(), /別のファイルが存在/);

  // 別のプログラムへのシンボリックリンクも conflict で保護する
  await fs.unlink(target);
  await fs.symlink("/usr/bin/true", target);
  assert.equal((await installerA.status()).state, "conflict");
  await assert.rejects(() => installerA.install(), /別のコマンド/);
});

test("sourcePath が存在しない場合および Windows では unavailable を返す", async () => {
  const installer = new CliInstaller({ sourcePath: "/nonexistent/bin/poem", targetPath: "/tmp/poem-none", platform: "darwin" });
  const status = await installer.status();
  assert.equal(status.available, false);
  assert.equal(status.state, "unavailable");

  const win = new CliInstaller({ sourcePath: "/tmp/poem.cmd", targetPath: "/tmp/out/poem.cmd", platform: "win32" });
  assert.equal((await win.status()).state, "unavailable");
});

test("isPoemCliTarget と壊れたシンボリックリンク判定、および管理者昇格フォールバックのクォート", async t => {
  assert.equal(isPoemCliTarget("/Applications/Poem.app/Contents/Resources/bin/poem"), true);
  assert.equal(isPoemCliTarget("/usr/bin/true"), false);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "poem-cli-admin-"));
  t.after(async () => {
    await fs.chmod(path.join(dir, "ro"), 0o755).catch(() => {});
    await fs.rm(dir, { recursive: true, force: true });
  });

  const appSource = path.join(dir, "Poem 'Test'.app", "Contents", "Resources", "bin", "poem");
  await fs.mkdir(path.dirname(appSource), { recursive: true });
  await fs.writeFile(appSource, "#!/bin/sh\n", "utf8");

  // 壊れたシンボリックリンク（存在しない Poem パス → other-poem、非 Poem パス → conflict）
  const brokenTarget = path.join(dir, "broken-poem");
  await fs.symlink("/Applications/OldPoem.app/Contents/Resources/bin/poem", brokenTarget);
  assert.equal((await new CliInstaller({ sourcePath: appSource, targetPath: brokenTarget, platform: "darwin" }).status()).state, "other-poem");
  await fs.unlink(brokenTarget);
  await fs.symlink("/nonexistent/other-tool", brokenTarget);
  assert.equal((await new CliInstaller({ sourcePath: appSource, targetPath: brokenTarget, platform: "darwin" }).status()).state, "conflict");

  // 読み取り専用ディレクトリでは EACCES になり runAdmin が呼ばれる
  const roDir = path.join(dir, "ro");
  await fs.mkdir(roDir, { recursive: true });
  await fs.chmod(roDir, 0o555);
  const roTarget = path.join(roDir, "poem");
  const adminCommands = [];
  const installer = new CliInstaller({
    sourcePath: appSource,
    targetPath: roTarget,
    platform: "darwin",
    runAdmin: async cmd => {
      adminCommands.push(cmd);
      await fs.chmod(roDir, 0o755);
      if (cmd.includes("ln -sfn")) await fs.symlink(appSource, roTarget);
      else if (cmd.includes("rm -f")) await fs.unlink(roTarget);
      await fs.chmod(roDir, 0o555);
    },
  });

  const installed = await installer.install();
  assert.equal(installed.state, "installed");
  assert.match(adminCommands[0], /ln -sfn/);
  assert.match(adminCommands[0], /Poem '\\''Test'\\''\.app/);

  const removed = await installer.uninstall();
  assert.equal(removed.state, "not-installed");
  assert.match(adminCommands[1], /^rm -f /);
});
