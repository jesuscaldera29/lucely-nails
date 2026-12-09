// Genera un par de llaves VAPID ECDSA P-256 para Cloudflare Workers Web Push
import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});

const pubJwk = publicKey.export({ format: 'jwk' });
const privJwk = privateKey.export({ format: 'jwk' });

const x = Buffer.from(pubJwk.x, 'base64url');
const y = Buffer.from(pubJwk.y, 'base64url');
const uncompressedPub = Buffer.concat([Buffer.from([0x04]), x, y]).toString('base64url');

console.log('VAPID_PUBLIC_KEY=' + uncompressedPub);
console.log('VAPID_PRIVATE_KEY=' + privJwk.d);
