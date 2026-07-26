'use strict';

/**
 * Blank Page
 * Zero friction capture: one click and you are typing in a note that is already
 * named, filed and tagged. Every behaviour is a profile, so the plugin adapts to
 * the workflow instead of the other way around.
 */

const {
  Plugin,
  PluginSettingTab,
  Setting,
  TFolder,
  TFile,
  MarkdownView,
  Notice,
  moment,
} = require('obsidian');

const WEEKDAYS = {
  sun: 0, sunday: 0, dom: 0,
  mon: 1, monday: 1, seg: 1,
  tue: 2, tuesday: 2, ter: 2,
  wed: 3, wednesday: 3, qua: 3,
  thu: 4, thursday: 4, qui: 4,
  fri: 5, friday: 5, sex: 5,
  sat: 6, saturday: 6, sab: 6,
};

const QUICK_NOTE = {
  id: 'quick-note',
  name: 'Quick note',
  folder: '',
  fileName: '{{date}} {{time}}',
  template: '',
  schedule: '',
  useContextFolder: false,
  openInNewTab: false,
  adoptNativeNewNote: false,
  addToInbox: false,
};

const CLASS_NOTES = {
  id: 'class-notes',
  name: 'Class notes',
  folder: '',
  fileName: '{{folder}} {{date}}',
  template: [
    '---',
    'type: class',
    'course: {{folder}}',
    'date: {{date}}',
    'tags:',
    '  - class',
    '  - {{folder}}',
    '  - raw',
    '---',
    '',
    '',
  ].join('\n'),
  schedule: '',
  useContextFolder: true,
  openInNewTab: false,
  adoptNativeNewNote: true,
  addToInbox: true,
};

const DEFAULT_SETTINGS = {
  profiles: [QUICK_NOTE],
  inboxFile: '',
  lastFolder: '',
};

const INBOX_HEADER = [
  '---',
  'type: inbox',
  '---',
  '',
  '# Capture inbox',
  '',
  'One line per note created by Blank Page. Delete the line once the note is processed.',
  'Wikilinks follow renames, so a line keeps pointing at the right note.',
  '',
  '## Queue',
  '',
].join('\n');

function fmt(pattern) {
  if (typeof moment === 'function') return moment().format(pattern);
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return pattern
    .replace(/YYYY/g, d.getFullYear())
    .replace(/MM/g, p(d.getMonth() + 1))
    .replace(/DD/g, p(d.getDate()))
    .replace(/HH/g, p(d.getHours()))
    .replace(/mm/g, p(d.getMinutes()))
    .replace(/ss/g, p(d.getSeconds()));
}

function slug(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function nowInWeek() {
  const d = new Date();
  return d.getDay() * 1440 + d.getHours() * 60 + d.getMinutes();
}

/** "mon 08:00-11:40 > Courses/Data Engineering" */
function parseSchedule(text) {
  const slots = [];
  for (const raw of (text || '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(\w+)\s+(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*(?:>\s*(.+))?$/);
    if (!m) continue;
    const day = WEEKDAYS[m[1].toLowerCase()];
    if (day === undefined) continue;
    slots.push({
      day,
      from: Number(m[2]) * 60 + Number(m[3]),
      to: Number(m[4]) * 60 + Number(m[5]),
      folder: (m[6] || '').trim(),
    });
  }
  return slots;
}

function isUntitled(basename) {
  return /^(untitled|sem t[íi]tulo|sin t[íi]tulo|sans titre)( \d+)?$/i.test(basename);
}

function sanitize(name) {
  return name.replace(/[\\/:*?"<>|#^[\]]/g, '-').replace(/\s+/g, ' ').trim();
}

class BlankPagePlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.creating = false;

    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (!(file instanceof TFolder)) return;
        for (const profile of this.settings.profiles) {
          menu.addItem((item) =>
            item
              .setTitle(profile.name)
              .setIcon('file-plus')
              .onClick(() => this.createNote(profile, file))
          );
        }
      })
    );

    this.addRibbonIcon('file-plus', 'Blank Page', () => this.createFromActiveProfile());

    this.addCommand({
      id: 'capture',
      name: 'New note (active profile)',
      callback: () => this.createFromActiveProfile(),
    });

    for (const profile of this.settings.profiles) {
      this.addCommand({
        id: `capture-${profile.id}`,
        name: `New note: ${profile.name}`,
        callback: () => this.createNote(profile, this.resolveFolder(profile)),
      });
    }

    // obsidian://blank-page?vault=MyVault&profile=Class%20notes
    this.registerObsidianProtocolHandler('blank-page', (params) => {
      const wanted = (params.profile || '').toLowerCase();
      const profile =
        this.settings.profiles.find((p) => p.name.toLowerCase() === wanted || p.id === wanted) ||
        this.activeProfile();
      if (profile) this.createNote(profile, this.resolveFolder(profile));
    });

    // take over the native "New note" inside folders a profile owns
    this.app.workspace.onLayoutReady(() => {
      this.registerEvent(
        this.app.vault.on('create', (file) => {
          if (this.creating) return;
          if (!(file instanceof TFile) || file.extension !== 'md') return;
          const profile = this.profileOwning(file.path);
          if (!profile) return;
          window.setTimeout(() => this.adoptNativeNote(file, profile), 60);
        })
      );
    });

    this.addSettingTab(new BlankPageSettingTab(this.app, this));
  }

  async loadSettings() {
    const stored = (await this.loadData()) || {};
    this.settings = Object.assign({}, DEFAULT_SETTINGS, stored);
    if (!Array.isArray(this.settings.profiles) || this.settings.profiles.length === 0) {
      this.settings.profiles = [Object.assign({}, QUICK_NOTE)];
    }
    this.settings.profiles = this.settings.profiles.map((p, i) =>
      Object.assign({}, QUICK_NOTE, { id: p.id || `profile-${i + 1}` }, p)
    );
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  // ---------- profile resolution ----------

  activeProfile() {
    const now = nowInWeek();
    for (const profile of this.settings.profiles) {
      for (const slot of parseSchedule(profile.schedule)) {
        const from = slot.day * 1440 + slot.from;
        const to = slot.day * 1440 + slot.to;
        if (now >= from && now <= to) return profile;
      }
    }
    return this.settings.profiles[0];
  }

  scheduledFolder(profile) {
    const now = nowInWeek();
    for (const slot of parseSchedule(profile.schedule)) {
      const from = slot.day * 1440 + slot.from;
      const to = slot.day * 1440 + slot.to;
      if (now >= from && now <= to && slot.folder) {
        const target = this.app.vault.getAbstractFileByPath(slot.folder);
        if (target instanceof TFolder) return target;
      }
    }
    return null;
  }

  /** schedule slot, then profile folder, then the folder in view, then last used */
  resolveFolder(profile) {
    const scheduled = this.scheduledFolder(profile);
    if (scheduled) return scheduled;

    const active = this.app.workspace.getActiveFile();
    if (profile.useContextFolder && active && active.parent && this.inScope(profile, active.path)) {
      return active.parent;
    }

    if (profile.folder) {
      const fixed = this.app.vault.getAbstractFileByPath(profile.folder);
      if (fixed instanceof TFolder) return fixed;
    }

    if (active && active.parent) return active.parent;

    if (this.settings.lastFolder) {
      const last = this.app.vault.getAbstractFileByPath(this.settings.lastFolder);
      if (last instanceof TFolder) return last;
    }
    return this.app.vault.getRoot();
  }

  inScope(profile, path) {
    const root = (profile.folder || '').replace(/\/+$/, '');
    return !root || path.startsWith(`${root}/`);
  }

  profileOwning(path) {
    for (const profile of this.settings.profiles) {
      if (!profile.adoptNativeNewNote) continue;
      if (this.inScope(profile, path)) return profile;
    }
    return null;
  }

  // ---------- placeholders ----------

  countNotes(folder) {
    return folder.children.filter((c) => c instanceof TFile && c.extension === 'md').length;
  }

  expand(text, ctx) {
    return (text || '').replace(/\{\{(\w+)(?::([^}]*))?\}\}/g, (all, key, arg) => {
      switch (key.toLowerCase()) {
        case 'date':
          return fmt(arg || 'YYYY-MM-DD');
        case 'time':
          return fmt(arg || 'HH:mm');
        case 'folder':
          return ctx.folder.name || ctx.vault;
        case 'folderpath':
          return ctx.folder.path;
        case 'folderslug':
          return slug(ctx.folder.name || ctx.vault);
        case 'vault':
          return ctx.vault;
        case 'n':
          return String(ctx.index).padStart(Number(arg) || 2, '0');
        case 'title':
          return ctx.title || '';
        default:
          return all;
      }
    });
  }

  freePath(folder, name) {
    const base = folder.isRoot() ? '' : `${folder.path}/`;
    let path = `${base}${name}.md`;
    let n = 2;
    while (this.app.vault.getAbstractFileByPath(path)) {
      path = `${base}${name} ${n}.md`;
      n++;
    }
    return path;
  }

  // ---------- creation ----------

  async createFromActiveProfile() {
    const profile = this.activeProfile();
    if (!profile) {
      new Notice('Blank Page: no profile configured.');
      return;
    }
    await this.createNote(profile, this.resolveFolder(profile));
  }

  async createNote(profile, folder) {
    if (!(folder instanceof TFolder)) {
      new Notice('Blank Page: could not resolve a target folder.');
      return;
    }

    const ctx = {
      folder,
      vault: this.app.vault.getName(),
      index: this.countNotes(folder) + 1,
      title: '',
    };
    const name = sanitize(this.expand(profile.fileName || '{{date}}', ctx)) || fmt('YYYY-MM-DD HH-mm');
    const path = this.freePath(folder, name);
    ctx.title = path.split('/').pop().replace(/\.md$/, '');

    try {
      this.creating = true;
      const note = await this.app.vault.create(path, this.expand(profile.template, ctx));
      this.settings.lastFolder = folder.path;
      await this.saveSettings();
      if (profile.addToInbox) await this.addToInbox(note);
      await this.openAtEnd(note, profile.openInNewTab);
    } catch (e) {
      new Notice(`Blank Page: ${e.message}`);
    } finally {
      this.creating = false;
    }
  }

  /** the native "New note" already fired: fill it in and rename it if still untitled */
  async adoptNativeNote(file, profile) {
    if (!(file instanceof TFile) || !file.parent) return;
    const body = await this.app.vault.read(file);
    if (body.trim() !== '') return;

    const ctx = {
      folder: file.parent,
      vault: this.app.vault.getName(),
      index: this.countNotes(file.parent),
      title: file.basename,
    };
    if (profile.template) await this.app.vault.modify(file, this.expand(profile.template, ctx));
    await this.openAtEnd(file, false);

    window.setTimeout(async () => {
      if (isUntitled(file.basename)) {
        const name = sanitize(this.expand(profile.fileName || '{{date}}', ctx));
        if (name) {
          try {
            await this.app.fileManager.renameFile(file, this.freePath(file.parent, name));
          } catch (e) {
            // name taken or rename in flight: keep whatever is there
          }
        }
      }
      if (profile.addToInbox) await this.addToInbox(file);
    }, 1500);
  }

  async addToInbox(note) {
    const path = (this.settings.inboxFile || '').trim();
    if (!path) return;
    const line = `- [[${note.basename}]] · ${fmt('YYYY-MM-DD HH:mm')}\n`;
    try {
      const inbox = this.app.vault.getAbstractFileByPath(path);
      if (inbox instanceof TFile) await this.app.vault.append(inbox, line);
      else await this.app.vault.create(path, INBOX_HEADER + line);
    } catch (e) {
      new Notice(`Blank Page: could not write to the inbox (${e.message})`);
    }
  }

  async openAtEnd(note, newTab) {
    const active = this.app.workspace.getActiveFile();
    if (!active || active.path !== note.path) {
      await this.app.workspace.getLeaf(!!newTab).openFile(note);
    }
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.file && view.file.path === note.path) {
      const editor = view.editor;
      editor.setCursor({ line: editor.lastLine(), ch: 0 });
      editor.focus();
    }
  }
}

class BlankPageSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName('Inbox file')
      .setDesc('Every note created by a profile with "add to inbox" logs a line here. Leave empty to disable.')
      .addText((t) =>
        t
          .setPlaceholder('Inbox.md')
          .setValue(this.plugin.settings.inboxFile)
          .onChange(async (v) => {
            this.plugin.settings.inboxFile = v.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Profiles')
      .setDesc('Each profile is one entry in the folder context menu, one command you can bind a hotkey to, and one target for the URI.')
      .addButton((b) =>
        b.setButtonText('Add profile').onClick(async () => {
          this.plugin.settings.profiles.push(
            Object.assign({}, QUICK_NOTE, {
              id: `profile-${Date.now()}`,
              name: `Profile ${this.plugin.settings.profiles.length + 1}`,
            })
          );
          await this.plugin.saveSettings();
          this.display();
        })
      )
      .addButton((b) =>
        b.setButtonText('Add class notes preset').onClick(async () => {
          this.plugin.settings.profiles.push(
            Object.assign({}, CLASS_NOTES, { id: `class-notes-${Date.now()}` })
          );
          await this.plugin.saveSettings();
          this.display();
        })
      );

    this.plugin.settings.profiles.forEach((profile, i) => this.renderProfile(containerEl, profile, i));

    const help = containerEl.createEl('div', { cls: 'setting-item-description' });
    help.createEl('p', {
      text: 'Placeholders: {{date}} {{date:YYYY-MM-DD}} {{time}} {{folder}} {{folderPath}} {{folderSlug}} {{n}} {{n:3}} {{title}} {{vault}}',
    });
    help.createEl('p', {
      text: 'Schedule lines: "mon 08:00-11:40 > Courses/Data Engineering". The folder after > wins over the profile folder while the slot is running.',
    });
    help.createEl('p', {
      text: `URI: obsidian://blank-page?vault=${this.app.vault.getName()}&profile=Quick%20note`,
    });
  }

  renderProfile(containerEl, profile, index) {
    const box = containerEl.createDiv({ cls: 'blank-page-profile' });
    box.style.borderTop = '1px solid var(--background-modifier-border)';
    box.style.paddingTop = '8px';
    box.style.marginTop = '12px';

    const save = async () => this.plugin.saveSettings();

    new Setting(box)
      .setName(profile.name || 'Profile')
      .setHeading()
      .addExtraButton((b) =>
        b
          .setIcon('trash')
          .setTooltip('Delete profile')
          .onClick(async () => {
            this.plugin.settings.profiles.splice(index, 1);
            await save();
            this.display();
          })
      );

    new Setting(box).setName('Name').addText((t) =>
      t.setValue(profile.name).onChange(async (v) => {
        profile.name = v;
        await save();
      })
    );

    new Setting(box)
      .setName('Folder')
      .setDesc('Scope of the profile: the fixed target, and the subtree where it takes over the native "New note". Empty means the whole vault.')
      .addText((t) =>
        t
          .setPlaceholder('Courses/Data Engineering')
          .setValue(profile.folder)
          .onChange(async (v) => {
            profile.folder = v.trim();
            await save();
          })
      );

    new Setting(box)
      .setName('File name')
      .setDesc('Placeholders allowed. Example: {{folder}} {{date}}')
      .addText((t) =>
        t
          .setPlaceholder('{{date}} {{time}}')
          .setValue(profile.fileName)
          .onChange(async (v) => {
            profile.fileName = v;
            await save();
          })
      );

    new Setting(box)
      .setName('Template')
      .setDesc('Written into the new note. Keep it short: the point is an empty page, not a form.')
      .addTextArea((t) => {
        t.setValue(profile.template).onChange(async (v) => {
          profile.template = v;
          await save();
        });
        t.inputEl.rows = 8;
        t.inputEl.style.width = '100%';
      });

    new Setting(box)
      .setName('Schedule')
      .setDesc('One line per slot: "mon 08:00-11:40 > Courses/Data Engineering". During a slot this profile is the active one.')
      .addTextArea((t) => {
        t.setValue(profile.schedule).onChange(async (v) => {
          profile.schedule = v;
          await save();
        });
        t.inputEl.rows = 5;
        t.inputEl.style.width = '100%';
      });

    new Setting(box)
      .setName('Take over the native "New note"')
      .setDesc('A new empty note created inside this profile folder gets the template and the name automatically.')
      .addToggle((t) =>
        t.setValue(profile.adoptNativeNewNote).onChange(async (v) => {
          profile.adoptNativeNewNote = v;
          await save();
        })
      );

    new Setting(box)
      .setName('Follow the folder you are in')
      .setDesc('On: the note lands in the folder of the note you have open (inside the folder above). Off: always the fixed folder.')
      .addToggle((t) =>
        t.setValue(profile.useContextFolder).onChange(async (v) => {
          profile.useContextFolder = v;
          await save();
        })
      );

    new Setting(box).setName('Add to inbox').addToggle((t) =>
      t.setValue(profile.addToInbox).onChange(async (v) => {
        profile.addToInbox = v;
        await save();
      })
    );

    new Setting(box).setName('Open in a new tab').addToggle((t) =>
      t.setValue(profile.openInNewTab).onChange(async (v) => {
        profile.openInNewTab = v;
        await save();
      })
    );
  }
}

module.exports = BlankPagePlugin;
