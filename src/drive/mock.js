import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function id() {
  return `mock_${crypto.randomBytes(8).toString('hex')}`;
}

export function createMockDrive(config) {
  const root = path.resolve(config.mockDir);
  const metaPath = path.join(root, 'meta.json');
  const blobDir = path.join(root, 'blobs');
  fs.mkdirSync(blobDir, { recursive: true });

  let state = { files: {} };
  if (fs.existsSync(metaPath)) {
    state = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  }
  const sessions = new Map();

  function save() {
    fs.writeFileSync(metaPath, JSON.stringify(state));
  }

  function file(fileId) {
    const found = state.files[fileId];
    if (!found) {
      const error = new Error('파일을 찾지 못했습니다.');
      error.code = 'notfound';
      error.status = 404;
      throw error;
    }
    return found;
  }

  return {
    async ensureLayout(rootName, inboxName, workingName, doneName) {
      let rootFolder = Object.values(state.files).find((item) => item.name === rootName && item.mimeType === 'application/vnd.google-apps.folder' && !item.parentId);
      if (!rootFolder) {
        rootFolder = {
          id: id(),
          name: rootName,
          mimeType: 'application/vnd.google-apps.folder',
          parentId: null,
          createdTime: new Date().toISOString(),
        };
        state.files[rootFolder.id] = rootFolder;
      }
      function child(name) {
        let folder = Object.values(state.files).find((item) => item.parentId === rootFolder.id && item.name === name);
        if (!folder) {
          folder = {
            id: id(),
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parentId: rootFolder.id,
            createdTime: new Date().toISOString(),
          };
          state.files[folder.id] = folder;
        }
        return folder.id;
      }
      const layout = {
        rootId: rootFolder.id,
        inboxId: child(inboxName),
        workingId: child(workingName),
        doneId: child(doneName),
      };
      save();
      return layout;
    },
    async listChildFolders(parentId, namePrefix) {
      return Object.values(state.files)
        .filter((item) => item.parentId === parentId && item.mimeType === 'application/vnd.google-apps.folder' && String(item.name).startsWith(namePrefix))
        .map((item) => ({ ...item }));
    },
    async createFolder(parentId, name) {
      const folder = {
        id: id(),
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parentId: parentId || null,
        createdTime: new Date().toISOString(),
      };
      state.files[folder.id] = folder;
      save();
      return { ...folder };
    },
    async deleteFile(fileId) {
      const children = Object.values(state.files).filter((item) => item.parentId === fileId);
      for (const child of children) await this.deleteFile(child.id);
      const target = state.files[fileId];
      if (target?.blob) {
        const blobPath = path.join(blobDir, target.blob);
        if (fs.existsSync(blobPath)) fs.unlinkSync(blobPath);
      }
      delete state.files[fileId];
      save();
    },
    async uploadText(parentId, name, mimeType, text) {
      const item = {
        id: id(),
        name,
        mimeType,
        parentId,
        createdTime: new Date().toISOString(),
        size: Buffer.byteLength(text),
        text,
      };
      state.files[item.id] = item;
      save();
      return { id: item.id, name, mimeType, size: item.size };
    },
    async updateText(fileId, mimeType, text) {
      const item = file(fileId);
      item.mimeType = mimeType;
      item.text = text;
      item.size = Buffer.byteLength(text);
      save();
      return { id: item.id, name: item.name, mimeType, size: item.size };
    },
    async readText(fileId) {
      const item = file(fileId);
      if (typeof item.text === 'string') return item.text;
      if (item.blob) return fs.readFileSync(path.join(blobDir, item.blob), 'utf8');
      return '';
    },
    async listChildren(parentId) {
      return Object.values(state.files)
        .filter((item) => item.parentId === parentId)
        .map((item) => ({
          id: item.id,
          name: item.name,
          mimeType: item.mimeType,
          size: item.size,
          createdTime: item.createdTime,
        }));
    },
    async createResumableSession({ parentId, name, mimeType, size }) {
      const token = crypto.randomBytes(16).toString('hex');
      const blobName = `${token}.bin`;
      const blobPath = path.join(blobDir, blobName);
      const handle = await fs.promises.open(blobPath, 'w');
      await handle.close();
      sessions.set(token, {
        parentId,
        name,
        mimeType,
        size,
        received: 0,
        blobName,
        blobPath,
      });
      return `/api/mock-upload/${token}`;
    },
    async acceptChunk(token, buffer, contentRange) {
      const session = sessions.get(token);
      if (!session) {
        const error = new Error('업로드 세션이 없습니다.');
        error.status = 404;
        return { status: 404, body: error.message };
      }
      const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
      let start = session.received;
      let end = start + data.length - 1;
      const match = /bytes (\d+)-(\d+)\/(\d+)/.exec(contentRange || '');
      if (match) {
        start = Number(match[1]);
        end = Number(match[2]);
        session.size = Number(match[3]);
      }
      const handle = await fs.promises.open(session.blobPath, 'r+');
      if (data.length) await handle.write(data, 0, data.length, start);
      await handle.close();
      session.received = Math.max(session.received, end + 1);
      if (session.received < session.size) {
        return { status: 308, range: `bytes=0-${session.received - 1}` };
      }
      const item = {
        id: id(),
        name: session.name,
        mimeType: session.mimeType,
        parentId: session.parentId,
        createdTime: new Date().toISOString(),
        size: session.received,
        blob: session.blobName,
      };
      state.files[item.id] = item;
      sessions.delete(token);
      save();
      return { status: 200, body: { id: item.id, name: item.name, size: item.size } };
    },
  };
}
