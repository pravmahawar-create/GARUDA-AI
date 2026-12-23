const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const imageAttachment = require("./imageAttachment");
const { dispatchCommand, executeImageCommand, ToolRunner } = require("./garudaAgent");

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const VALID_GIF = Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary");
const VALID_WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")]);
const VALID_BMP = Buffer.from([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00]);

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}\n    ${err.message}`);
    failed++;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}\n    ${err.message}`);
    failed++;
  }
}

function makeTempDirs() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-img-test-"));
  const repoDir = path.join(base, "repo");
  const evilPrefixDir = path.join(base, "repo-evil");
  const externalDir = path.join(base, "external folder");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.mkdirSync(evilPrefixDir, { recursive: true });
  fs.mkdirSync(externalDir, { recursive: true });
  return { base, repoDir, evilPrefixDir, externalDir };
}

(async () => {
  console.log("\nRunning GARUDA CLI Image Attachment tests...\n");
  const { base, repoDir, evilPrefixDir, externalDir } = makeTempDirs();

  try {
    test("validateRasterImageBuffer accepts PNG, JPEG, GIF, WEBP, BMP", () => {
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(VALID_PNG, ".png").ok, true);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(VALID_JPEG, ".jpg").ok, true);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(VALID_GIF, ".gif").ok, true);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(VALID_WEBP, ".webp").ok, true);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(VALID_BMP, ".bmp").ok, true);
    });

    test("validateRasterImageBuffer rejects fake PNG, JSON, HTML, SVG, empty buffer", () => {
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.alloc(0), ".png").ok, false);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.from('{"error":"bad"}'), ".png").ok, false);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.from("<html><body>err</body></html>"), ".png").ok, false);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"), ".png").ok, false);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.from("plain text fake"), ".png").ok, false);
      assert.strictEqual(imageAttachment.validateRasterImageBuffer(Buffer.from("not a bmp"), ".bmp").ok, false);
    });

    test("stageImageFile copies external image into .garuda/images/", () => {
      const extFile = path.join(externalDir, "my screenshot.png");
      fs.writeFileSync(extFile, VALID_PNG);
      const res = imageAttachment.stageImageFile(`"${extFile}"`, { rootDir: repoDir });
      assert.strictEqual(res.ok, true, res.error);
      assert.strictEqual(res.reused, false);
      assert.ok(res.relativePath.startsWith(".garuda/images/"), `Unexpected relPath: ${res.relativePath}`);
      assert.ok(fs.existsSync(res.stagedPath));
      assert.deepStrictEqual(fs.readFileSync(res.stagedPath), VALID_PNG);
    });

    test("stageImageFile reuses image already inside repo without duplicating", () => {
      const inside = path.join(repoDir, "inside.jpg");
      fs.writeFileSync(inside, VALID_JPEG);
      const res = imageAttachment.stageImageFile(inside, { rootDir: repoDir });
      assert.strictEqual(res.ok, true, res.error);
      assert.strictEqual(res.reused, true);
      assert.strictEqual(res.relativePath, "inside.jpg");
    });

    test("stageImageFile defeats prefix-confusion (repo-evil is staged, not reused)", () => {
      const evilFile = path.join(evilPrefixDir, "pic.png");
      fs.writeFileSync(evilFile, VALID_PNG);
      const res = imageAttachment.stageImageFile(evilFile, { rootDir: repoDir });
      assert.strictEqual(res.ok, true, res.error);
      assert.strictEqual(res.reused, false);
      assert.ok(res.relativePath.startsWith(".garuda/images/"));
    });

    test("stageImageFile rejects invalid extension, empty, oversized, fake, null-byte, reserved", () => {
      const txtFile = path.join(externalDir, "secret.env");
      fs.writeFileSync(txtFile, "SECRET=123");
      assert.strictEqual(imageAttachment.stageImageFile(txtFile, { rootDir: repoDir }).ok, false);

      const svgFile = path.join(externalDir, "icon.svg");
      fs.writeFileSync(svgFile, "<svg></svg>");
      assert.strictEqual(imageAttachment.stageImageFile(svgFile, { rootDir: repoDir }).ok, false);

      const emptyPng = path.join(externalDir, "empty.png");
      fs.writeFileSync(emptyPng, Buffer.alloc(0));
      assert.strictEqual(imageAttachment.stageImageFile(emptyPng, { rootDir: repoDir }).ok, false);

      const fakePng = path.join(externalDir, "fake.png");
      fs.writeFileSync(fakePng, Buffer.from("not really a png"));
      assert.strictEqual(imageAttachment.stageImageFile(fakePng, { rootDir: repoDir }).ok, false);

      const bigPng = path.join(externalDir, "big.png");
      fs.writeFileSync(bigPng, VALID_PNG);
      assert.strictEqual(imageAttachment.stageImageFile(bigPng, { rootDir: repoDir, maxBytes: 4 }).ok, false);

      assert.strictEqual(imageAttachment.stageImageFile("bad\0path.png", { rootDir: repoDir }).ok, false);
      assert.strictEqual(imageAttachment.stageImageFile(path.join(externalDir, "missing.png"), { rootDir: repoDir }).ok, false);
      assert.strictEqual(imageAttachment.stageImageFile(externalDir, { rootDir: repoDir }).ok, false);
      if (process.platform === "win32") {
        assert.strictEqual(imageAttachment.stageImageFile("CON.png", { rootDir: repoDir }).ok, false);
      }
    });

    test("parseImageCommandArg handles help, clipboard, quoted & unquoted paths with spaces", () => {
      assert.strictEqual(imageAttachment.parseImageCommandArg("").mode, "help");
      const clip1 = imageAttachment.parseImageCommandArg("clip error kya hai?");
      assert.strictEqual(clip1.mode, "clipboard");
      assert.strictEqual(clip1.question, "error kya hai?");

      const clip2 = imageAttachment.parseImageCommandArg("paste");
      assert.strictEqual(clip2.mode, "clipboard");

      const quoted = imageAttachment.parseImageCommandArg('"C:\\Users\\hp\\My Pics\\bug 1.png" isme error kya hai');
      assert.strictEqual(quoted.mode, "file");
      assert.strictEqual(quoted.filePath, "C:\\Users\\hp\\My Pics\\bug 1.png");
      assert.strictEqual(quoted.question, "isme error kya hai");

      const existingSpaced = path.join(externalDir, "space name.png");
      fs.writeFileSync(existingSpaced, VALID_PNG);
      const unquotedExact = imageAttachment.parseImageCommandArg(existingSpaced);
      assert.strictEqual(unquotedExact.mode, "file");
      assert.strictEqual(unquotedExact.filePath, existingSpaced);

      const unquotedWithQ = imageAttachment.parseImageCommandArg(`${existingSpaced} batao kya likha hai`);
      assert.strictEqual(unquotedWithQ.mode, "file");
      assert.strictEqual(unquotedWithQ.filePath, existingSpaced);
      assert.strictEqual(unquotedWithQ.question, "batao kya likha hai");
    });

    test("autoStageImagesInMessage stages quoted & unquoted external paths and warns on fake images", () => {
      const ext1 = path.join(externalDir, "shot one.png");
      const ext2 = path.join(externalDir, "shot_two.jpg");
      const fake = path.join(externalDir, "fake_auto.png");
      fs.writeFileSync(ext1, VALID_PNG);
      fs.writeFileSync(ext2, VALID_JPEG);
      fs.writeFileSync(fake, Buffer.from("fake data"));

      const msg = `Ye dekho "${ext1}" aur ${ext2} aur "${fake}"`;
      const res = imageAttachment.autoStageImagesInMessage(msg, { rootDir: repoDir });
      assert.strictEqual(res.attachments.length, 2, `Expected 2 attachments, got ${res.attachments.length}`);
      assert.strictEqual(res.warnings.length, 1, `Expected 1 warning, got ${res.warnings.length}`);
      assert.ok(res.text.includes("[ATTACHED IMAGES STAGED SAFELY IN REPOSITORY:"));
      assert.ok(!res.text.includes(ext1));
      assert.ok(!res.text.includes(ext2));
    });

    test("dispatchCommand routes /image and /img deterministically", () => {
      assert.deepStrictEqual(dispatchCommand("/image"), { type: "image", arg: "" });
      assert.deepStrictEqual(dispatchCommand("/img clip error batao"), { type: "image", arg: "clip error batao" });
      assert.deepStrictEqual(dispatchCommand('/image "C:\\tmp\\a.png" check'), { type: "image", arg: '"C:\\tmp\\a.png" check' });
    });

    await testAsync("executeImageCommand stages external image, calls readImageFn, and appends to history", async () => {
      const extFile = path.join(externalDir, "cmd_test.png");
      fs.writeFileSync(extFile, VALID_PNG);
      const history = [];
      let capturedPath = null;
      let capturedQ = null;

      const res = await executeImageCommand(`"${extFile}" analyze ui`, history, {
        rootDir: repoDir,
        readImageFn: async (fp, q) => {
          capturedPath = fp;
          capturedQ = q;
          return "👁️ Mock Vision: Button alignment looks good.";
        }
      });

      assert.strictEqual(res.success, true);
      assert.ok(capturedPath.startsWith(".garuda/images/"));
      assert.strictEqual(capturedQ, "analyze ui");
      assert.strictEqual(history.length, 2);
      assert.ok(history[0].content.includes(capturedPath));
      assert.ok(history[1].content.includes("Mock Vision"));
    });

    await testAsync("ToolRunner.readImage still blocks traversal AND gives /image tip", async () => {
      const escaped = await ToolRunner.readImage("../../outside.png", "test");
      assert.ok(escaped.includes("GARUDA SECURITY BLOCK"), `Missing security block: ${escaped}`);
      assert.ok(escaped.includes("/image"), `Missing /image tip: ${escaped}`);
    });

    test("autoStageImagesInMessage handles parens, brackets, trailing dot, colon prefix, smart quotes, and file:// URIs", () => {
      const specialDir = path.join(base, "My Shots (2026)");
      fs.mkdirSync(specialDir, { recursive: true });
      const fParens = path.join(specialDir, "bug (1).png");
      const fPlain = path.join(specialDir, "plain.png");
      fs.writeFileSync(fParens, VALID_PNG);
      fs.writeFileSync(fPlain, VALID_PNG);
      const fileUri = "file:///" + fPlain.replace(/\\/g, "/");

      const cases = [
        `ye dekho (${fParens}) error hai`,
        `ye dekho [${fPlain}]`,
        `check ${fPlain}.`,
        `image:${fPlain}`,
        `\u201c${fPlain}\u201d`,
        `check ${fileUri}`
      ];

      for (const msg of cases) {
        const r = imageAttachment.autoStageImagesInMessage(msg, { rootDir: repoDir });
        assert.strictEqual(r.attachments.length, 1, `Expected 1 attachment for: ${msg} (got ${r.attachments.length})`);
      }

      // Verify stageImageFile and parseImageCommandArg with smart quotes & file:// URI
      const smartParsed = imageAttachment.parseImageCommandArg(`\u201c${fPlain}\u201d error batao`);
      assert.strictEqual(smartParsed.filePath, fPlain);
      assert.strictEqual(smartParsed.question, "error batao");
      assert.strictEqual(imageAttachment.stageImageFile(`\u201c${fPlain}\u201d`, { rootDir: repoDir }).ok, true);

      const uriParsed = imageAttachment.parseImageCommandArg(`${fileUri} ui check`);
      assert.strictEqual(path.resolve(uriParsed.filePath), path.resolve(fPlain));
      assert.strictEqual(uriParsed.question, "ui check");
      assert.strictEqual(imageAttachment.stageImageFile(fileUri, { rootDir: repoDir }).ok, true);
    });

    await testAsync("executeImageCommand rejects warning/error/empty vision responses without polluting history", async () => {
      const extFile = path.join(externalDir, "fail_test.png");
      fs.writeFileSync(extFile, VALID_PNG);

      for (const badResp of ["❌ Vision error: HTTP 500", "⚠️ Usage: missing", "🛡️ BLOCK", ""]) {
        const history = [];
        const res = await executeImageCommand(`"${extFile}" check`, history, {
          rootDir: repoDir,
          readImageFn: async () => badResp
        });
        assert.strictEqual(res.success, false, `Expected failure for response: ${JSON.stringify(badResp)}`);
        assert.strictEqual(history.length, 0, `Expected history untouched for: ${JSON.stringify(badResp)}`);
      }
    });
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
})();
