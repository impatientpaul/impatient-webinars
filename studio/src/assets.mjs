import {HttpError, safeFetch} from './util.mjs';
import {parseHTML} from 'linkedom';

export function publicImageURL(value) {
  let u;
  try { u = new URL(value); } catch { throw new HttpError(400, 'Use a complete HTTPS image address.'); }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') ||
      !host.includes('.') || /(^|\.)(localhost|local|internal|test|invalid)$/.test(host) ||
      host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    throw new HttpError(400, 'Use a public HTTPS image link, or upload the image.');
  }
  u.hash = '';
  return u;
}

export async function publicImage(value) {
  let url = publicImageURL(value);
  for (let hop = 0; hop < 5; hop++) {
    const r = await safeFetch(url.href, {redirect:'manual'});
    if ([301,302,303,307,308].includes(r.status)) {
      const target = r.headers.get('location');
      if (!target) throw new HttpError(400, 'The image link did not provide an image.');
      url = publicImageURL(new URL(target, url).href);
      continue;
    }
    if (!r.ok) {
      const host=url.hostname.replace(/^www\./,''),name=host==='unsplash.com'?'Unsplash':host==='pexels.com'?'Pexels':'The image host';
      throw new HttpError(400, `${name} couldn’t provide this image to the app (HTTP ${r.status}). Open the link, download the image you’re licensed to use, and upload the file above. Your previous image hasn’t changed.`);
    }
    if((r.headers.get('content-type')||'').includes('text/html')) {
      const host=url.hostname.replace(/^www\./,'');
      if(!['unsplash.com','pexels.com'].includes(host))throw new HttpError(400,'This link opens a web page, not an image. Use an Unsplash or Pexels photo page, a direct image link, or upload a file.');
      const bytes=await assetBytes(r,1500000),{document}=parseHTML(new TextDecoder().decode(bytes));
      const value=document.querySelector('meta[property="og:image"]')?.getAttribute('content');
      if(!value)throw new HttpError(400,'The photo couldn’t be read from that page. Download it and upload the image instead.');
      const image=publicImageURL(new URL(value,url).href),allowed=host==='unsplash.com'?['images.unsplash.com','plus.unsplash.com']:['images.pexels.com'];
      if(!allowed.includes(image.hostname))throw new HttpError(400,'The page did not provide a supported photo. Download and upload it instead.');
      if(image.hostname==='plus.unsplash.com')throw new HttpError(400,'This is an Unsplash+ photo. Download the licensed image from your Unsplash+ account, then upload it here. Free Unsplash photo-page links can be imported directly.');
      // A fixed image format avoids AVIF negotiation, which cannot be validated here.
      image.searchParams.set('fm','jpg');image.searchParams.delete('auto');
      if(host==='unsplash.com'){for(const k of ['mark','mark-w','mark-align','mark-pad','blend','blend-w','blend-mode','blend-alpha','h','crop'])image.searchParams.delete(k);image.searchParams.set('w','2000');image.searchParams.set('fit','max');image.searchParams.set('q','85');}
      url=image;continue;
    }
    return r;
  }
  throw new HttpError(400, 'The image link redirects too many times. Upload the image instead.');
}

export async function assetBytes(response, limit = 15000000) {
  if (!response.ok) throw new HttpError(400, 'A page asset failed to load.');
  if (Number(response.headers.get('content-length')) > limit) throw new HttpError(400, 'A page asset exceeds 15 MB.');
  const reader = response.body?.getReader();
  if (!reader) throw new HttpError(400, 'A page asset was empty.');
  const chunks = []; let size = 0;
  while (true) {
    const {done,value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); throw new HttpError(400, 'A page asset exceeds 15 MB.'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export function imageExtension(bytes) {
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'jpg';
  if ([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)) return 'png';
  const head = new TextDecoder().decode(bytes.subarray(0,12));
  if (/^GIF8[79]a/.test(head)) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8)==='WEBP') return 'webp';
  throw new HttpError(400, 'An image link returned something other than a JPG, PNG, WebP or GIF. Upload the image itself.');
}
