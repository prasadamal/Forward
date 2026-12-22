import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// Android draws the app behind the keyboard and no longer makes the window shorter, so a screen that does
// nothing about it hides the box being typed in, and the button below it. See KeyboardRoom in ui/primitives.
const files = ['screens', 'ui'].flatMap(dir =>
  readdirSync(join(__dirname, '..', dir))
    .filter(f => f.endsWith('.tsx') && f !== 'primitives.tsx')
    .map(f => ({ name: `${dir}/${f}`, text: readFileSync(join(__dirname, '..', dir, f), 'utf8') })),
);
const types = (s: string) => /<(TextField|SearchField|TextInput)\b/.test(s);

describe('typing stays above the keyboard', () => {
  it('finds the screens', () => expect(files.filter(f => types(f.text)).length).toBeGreaterThan(12));

  it.each(files.filter(f => types(f.text)).map(f => [f.name, f.text]))('%s', (_name, text) => {
    // A Sheet looks after the keyboard by itself; text boxes outside one need KeyboardRoom or StepBody.
    const outsideSheets = text.replace(/<Sheet\b[\s\S]*?<\/Sheet>/g, '');
    if (types(outsideSheets)) expect(text).toMatch(/<(KeyboardRoom|StepBody)\b/);
  });

  it('no screen makes its own arrangement', () => {
    for (const f of files) expect([f.name, /<KeyboardAvoidingView\b/.test(f.text)]).toEqual([f.name, false]);
  });
});
