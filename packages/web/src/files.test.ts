import { describe, expect, it, vi } from 'vitest';
import { dragAction, readTextFiles } from './files.js';

const MAX = 10;

function fake(size: number, text: () => Promise<string> = () => Promise.resolve('x')) {
  return { size, text: vi.fn(text) };
}

describe('readTextFiles', () => {
  it('reads files up to the cap, in order', async () => {
    expect(await readTextFiles([new Blob(['x'.repeat(MAX)])], MAX)).toEqual({
      kind: 'ok',
      texts: ['x'.repeat(MAX)],
    });
    expect(await readTextFiles([new Blob(['a\r\nb']), new Blob(['é'])], MAX)).toEqual({
      kind: 'ok',
      texts: ['a\r\nb', 'é'],
    });
  });

  it('refuses one byte over the cap without reading it', async () => {
    const file = fake(MAX + 1);
    expect(await readTextFiles([file], MAX)).toEqual({ kind: 'too-large' });
    expect(file.text).not.toHaveBeenCalled();
  });

  it('adds up the sizes of several files', async () => {
    const files = [fake(6), fake(5)];
    expect(await readTextFiles(files, MAX)).toEqual({ kind: 'too-large' });
    for (const f of files) expect(f.text).not.toHaveBeenCalled();
  });

  it('judges by content, never by the type the file claims', async () => {
    expect(await readTextFiles([new Blob(['index=web'], { type: 'image/png' })], MAX)).toEqual({
      kind: 'ok',
      texts: ['index=web'],
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    expect(await readTextFiles([new Blob([png], { type: 'text/plain' })], MAX)).toEqual({
      kind: 'not-text',
    });
  });

  it('allows stray control characters, but not two in a row', async () => {
    const read = (text: string) => readTextFiles([new Blob([text])], 100);
    expect((await read('a\u0000b\u001fc')).kind).toBe('ok');
    expect((await read('\t\n\v\f\r')).kind).toBe('ok');
    expect((await read('a\u0008\u000eb')).kind).toBe('not-text');
  });

  it('refuses every file if one is bad', async () => {
    expect(await readTextFiles([new Blob(['ok']), new Blob(['\0\0'])], MAX)).toEqual({
      kind: 'not-text',
    });
  });

  it('reports files that cannot be read, and an empty list', async () => {
    const folder = fake(0, () => Promise.reject(new Error('NotFoundError')));
    expect(await readTextFiles([folder], MAX)).toEqual({ kind: 'unreadable' });
    expect(await readTextFiles([], MAX)).toEqual({ kind: 'unreadable' });
  });
});

describe('dragAction', () => {
  const drag = { files: false, onTextField: false, dialogOpen: false };

  it('loads files wherever they land, unless a dialog is open', () => {
    expect(dragAction({ ...drag, files: true })).toBe('load');
    expect(dragAction({ ...drag, files: true, onTextField: true })).toBe('load');
    expect(dragAction({ ...drag, files: true, dialogOpen: true })).toBe('block');
  });

  it('leaves dragged text to the editor and form fields, and blocks it elsewhere', () => {
    expect(dragAction({ ...drag, onTextField: true })).toBe('leave');
    expect(dragAction({ ...drag, onTextField: true, dialogOpen: true })).toBe('leave');
    expect(dragAction(drag)).toBe('block');
  });
});
