import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cameraType, lensButtons, scannerCameras } from './cameras.js';

// As enumerateDevices() gives them: the label doubles as the id here
const devices = (...labels) =>
  labels.map((label) => ({ kind: 'videoinput', deviceId: label, label }));
const labels = (list) => list.map((c) => c.label);

const iPhonePro = devices(
  'Front Camera',
  'Front TrueDepth Camera',
  'Back Camera',
  'Back Ultra Wide Camera',
  'Back Telephoto Camera',
  'Back Dual Camera',
  'Back Dual Wide Camera',
  'Back Triple Camera',
);

test("an iPhone Pro's 8 cameras become its 3 back lenses", () => {
  assert.deepEqual(labels(scannerCameras(iPhonePro, 'Back Camera')), [
    'Back Camera',
    'Back Ultra Wide Camera',
    'Back Telephoto Camera',
  ]);
});

test('an iPhone without a telephoto lens offers 2', () => {
  const list = devices(
    'Front Camera',
    'Back Camera',
    'Back Ultra Wide Camera',
    'Back Dual Wide Camera',
  );
  assert.deepEqual(labels(scannerCameras(list, 'Back Camera')), [
    'Back Camera',
    'Back Ultra Wide Camera',
  ]);
});

test('the camera showing now is always offered, so the picker names it', () => {
  assert.deepEqual(labels(scannerCameras(iPhonePro, 'Back Triple Camera')), [
    'Back Triple Camera',
    'Back Camera',
    'Back Ultra Wide Camera',
    'Back Telephoto Camera',
  ]);
});

test("Android's back cameras stay and its front one goes", () => {
  const list = devices(
    'camera2 0, facing back',
    'camera2 1, facing front',
    'camera2 2, facing back',
  );
  assert.deepEqual(labels(scannerCameras(list, 'camera2 0, facing back')), [
    'camera2 0, facing back',
    'camera2 2, facing back',
  ]);
});

test('combined cameras are kept when they are all the phone lists', () => {
  const list = devices('Front Camera', 'Back Dual Wide Camera');
  assert.deepEqual(labels(scannerCameras(list, 'Back Dual Wide Camera')), [
    'Back Dual Wide Camera',
  ]);
});

test('a laptop webcam, microphones and repeats', () => {
  const list = [
    ...devices('FaceTime HD Camera', 'FaceTime HD Camera'),
    { kind: 'audioinput', deviceId: 'mic', label: 'MacBook Microphone' },
    { kind: 'videoinput', deviceId: '', label: '' }, // not allowed yet: no id
  ];
  assert.deepEqual(labels(scannerCameras(list, 'FaceTime HD Camera')), ['FaceTime HD Camera']);
});

test('camera types', () => {
  assert.equal(cameraType('Back Ultra Wide Camera'), 'Ultrawide');
  assert.equal(cameraType('Back Telephoto Camera'), 'Telephoto');
  assert.equal(cameraType('Back Triple Camera'), 'Combined');
  assert.equal(cameraType('Front TrueDepth Camera'), 'Front');
  assert.equal(cameraType('Back Camera'), 'Main');
  assert.equal(cameraType('FaceTime HD Camera'), 'Unknown');
  assert.equal(cameraType(), 'Unknown');
});

const texts = (list) => lensButtons(list).map((b) => b.text);

test("an iPhone's lens buttons read like its camera app: 0.5×, 1×, Zoom", () => {
  assert.deepEqual(texts(scannerCameras(iPhonePro, 'Back Camera')), ['0.5×', '1×', 'Zoom']);
  // Safari opened the combined camera, which picks its own lens
  assert.deepEqual(texts(scannerCameras(iPhonePro, 'Back Triple Camera')), [
    'Auto',
    '0.5×',
    '1×',
    'Zoom',
  ]);
  const [ultraWide] = lensButtons(scannerCameras(iPhonePro, 'Back Camera'));
  assert.deepEqual(ultraWide, {
    deviceId: 'Back Ultra Wide Camera',
    label: 'Back Ultra Wide Camera',
    text: '0.5×',
    order: 1,
  });
});

test("cameras whose labels don't say which lens they are get numbers, in the phone's order", () => {
  const android = devices('camera2 0, facing back', 'camera2 2, facing back');
  assert.deepEqual(texts(android), ['1', '2']);
  const unlabelled = [{ kind: 'videoinput', deviceId: 'x', label: '' }, ...devices('Back Camera')];
  assert.deepEqual(
    lensButtons(unlabelled).map((b) => [b.label, b.text]),
    [
      ['Camera 1', '1'],
      ['Back Camera', '2'],
    ],
  );
});
