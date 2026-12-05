// M0 exit criterion: the extension activates when a Kick Assembler file is opened.
const assert = require('node:assert');
const path = require('node:path');
const vscode = require('vscode');

const EXTENSION_ID = 'retrodub.rasterkick';

suite('RasterKick smoke', () => {
  test('is installed', () => {
    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(ext, `${EXTENSION_ID} not found`);
  });

  test('opening an .asm file sets language "kickass" and activates the extension', async () => {
    const file = path.join(__dirname, 'fixtures', 'hello.asm');
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc);
    assert.strictEqual(doc.languageId, 'kickass');

    const ext = vscode.extensions.getExtension(EXTENSION_ID);
    const api = await ext.activate();
    assert.ok(ext.isActive);
    assert.match(api.version, /^\d+\.\d+\.\d+/);
  });

  test('registers the About command', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('rasterkick.about'));
  });
});
