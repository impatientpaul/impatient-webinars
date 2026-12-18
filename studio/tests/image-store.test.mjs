import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './helpers.mjs';
import {ImageStore} from '../src/image-store.mjs';

test('page image storage retains exact bytes across parts, retries and cloning',async()=>{
  const db=database(),store=new ImageStore(db);
  const bytes=new Uint8Array(9*1024*1024);bytes.set([137,80,78,71,13,10,26,10]);bytes[bytes.length-1]=255;
  const upload=await store.createMultipartUpload('practice/photo.png',{httpMetadata:{contentType:'image/png'}});
  const multi=store.resumeMultipartUpload(upload.key,upload.uploadId);
  assert.equal(await store.get(upload.key),null);
  const first=await multi.uploadPart(1,bytes.slice(0,8*1024*1024));
  assert.deepEqual(await multi.uploadPart(1,bytes.slice(0,8*1024*1024)),first);
  const second=await multi.uploadPart(2,bytes.slice(8*1024*1024));
  await assert.rejects(multi.complete([first]),/incomplete/);
  await multi.complete([first,second]);
  const original=await store.get(upload.key);
  assert.deepEqual(new Uint8Array(await original.arrayBuffer()),bytes);
  await store.put('live/photo.png',original.body,{httpMetadata:{contentType:'image/png'}});
  await store.delete(upload.key);
  assert.equal(await store.get(upload.key),null);
  assert.deepEqual(new Uint8Array(await (await store.get('live/photo.png')).arrayBuffer()),bytes);
  db.sqlite.close();
});

test('page image storage refuses video, mismatched uploads and disguised files',async()=>{
  const db=database(),store=new ImageStore(db);
  await assert.rejects(store.createMultipartUpload('video',{httpMetadata:{contentType:'video/mp4'}}),/Recording uploads/);
  const u=await store.createMultipartUpload('image',{httpMetadata:{contentType:'image/png'}});
  await assert.rejects(store.resumeMultipartUpload('image','wrong').uploadPart(1,new Uint8Array([1])),/unavailable/);
  const m=store.resumeMultipartUpload('image',u.uploadId),part=await m.uploadPart(1,new TextEncoder().encode('<html>not an image</html>'));
  await assert.rejects(m.complete([part]),/other than/);
  assert.equal(await store.get('image'),null);
  db.sqlite.close();
});
