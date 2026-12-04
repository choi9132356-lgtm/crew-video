import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFolderName, storedFileName } from '../src/names.js';

test('폴더 이름에 슬래시와 제어문자가 들어가지 않는다', () => {
  const name = buildFolderName('20261204', '홍/길동', '밤공기\n라이브');
  assert.equal(name, '20261204_홍 길동_밤공기 라이브');
  assert.equal(name.includes('/'), false);
});

test('음원 파일 이름은 위험 문자만 빼고 원래 이름을 남긴다', () => {
  assert.equal(storedFileName('my song.mp3', 'audio'), 'my song.mp3');
  assert.equal(storedFileName('폴더/커버.PNG', 'cover'), '커버.PNG');
  assert.equal(storedFileName('order.json', 'audio'), 'audio-order.json');
  assert.equal(storedFileName('lyrics.txt', 'cover'), 'cover-lyrics.txt');
});
