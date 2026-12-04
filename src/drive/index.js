import { configProblem } from '../config.js';
import { createGoogleDrive } from './google.js';
import { createMockDrive } from './mock.js';

function blockedDrive(message) {
  async function fail() {
    const error = new Error(message);
    error.code = 'config';
    error.status = 503;
    throw error;
  }
  return {
    ensureLayout: fail,
    listChildFolders: fail,
    createFolder: fail,
    deleteFile: fail,
    uploadText: fail,
    updateText: fail,
    readText: fail,
    listChildren: fail,
    createResumableSession: fail,
  };
}

export function createDrive(config) {
  const problem = configProblem(config);
  if (problem) return blockedDrive(problem);
  if (config.authMode === 'mock') return createMockDrive(config);
  return createGoogleDrive(config);
}
