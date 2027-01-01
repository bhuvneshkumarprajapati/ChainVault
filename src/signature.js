// Offline, detached CMS integrity only. The signer is never trusted simply
// because a certificate is embedded in a document. No network fetches.
import { fromBER } from 'asn1js'
import { Certificate, ContentInfo, SignedData } from 'pkijs'
import { indiaSigner } from './india.js'
import { sha256 } from './model.js'

const unavailable = (message) => ({ state: 'unknown', message })
const failed = (message, integrity) => ({ state: 'warning', message, integrity })
const cmsData = '1.2.840.113549.1.7.1'
const strongHashes = ['2.16.840.1.101.3.4.2.1', '2.16.840.1.101.3.4.2.2', '2.16.840.1.101.3.4.2.3']
function readDER(bytes, padded = false) {
  if (!bytes.length || bytes.length > 512 * 1024) throw Error('Size')
  const { result, offset } = fromBER(bytes)
  if (
    offset < 1 ||
    (padded ? bytes.subarray(offset).some((v) => v !== 0) : offset !== bytes.length)
  )
    throw Error('Encoding')
  return result
}
async function signerPin(file) {
  if (file.size > 65536) throw Error('Size')
  let bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 45) {
    const match =
      /^-----BEGIN CERTIFICATE-----\s*([a-zA-Z0-9+/=\s]+)-----END CERTIFICATE-----\s*$/.exec(
        new TextDecoder().decode(bytes),
      )
    if (!match) throw Error('Expected one public certificate.')
    bytes = Uint8Array.from(atob(match[1].replace(/\s/g, '')), (c) => c.charCodeAt(0))
  }
  const cert = new Certificate({ schema: readDER(bytes) })
  return sha256(cert.toSchema().toBER(false))
}
async function cms(signature, content, pin, padded) {
  const info = new ContentInfo({ schema: readDER(signature, padded) })
  if (info.contentType !== '1.2.840.113549.1.7.2') return unavailable('Unsupported signature type.')
  const data = new SignedData({ schema: info.content })
  // Embedded content could be different from the selected bytes.
  if (
    data.encapContentInfo.eContent ||
    data.encapContentInfo.eContentType !== cmsData ||
    data.signerInfos.length !== 1
  )
    return unavailable('Choose a detached CMS signature for this exact file with one signer.')
  const signer = data.signerInfos[0]
  if (!strongHashes.includes(signer.digestAlgorithm.algorithmId))
    return unavailable('Only SHA-256, SHA-384 and SHA-512 signatures are supported.')
  if (signer.signedAttrs) {
    const attrs = signer.signedAttrs.attributes
    const digests = attrs.filter((a) => a.type === '1.2.840.113549.1.9.4')
    const types = attrs.filter((a) => a.type === '1.2.840.113549.1.9.3')
    if (
      digests.length !== 1 ||
      digests[0].values.length !== 1 ||
      types.length !== 1 ||
      types[0].values.length !== 1 ||
      types[0].values[0].valueBlock.toString() !== cmsData
    )
      return unavailable('The signed attributes could not be checked.')
  }
  let verified
  try {
    verified = await data.verify({
      signer: 0,
      data: content,
      extendedMode: true,
      checkChain: false,
    })
  } catch (error) {
    if (error.message.includes("Message digest doesn't match"))
      return failed(
        'The signed digest differs from the file. Request a fresh copy from the issuer.',
        'mismatch',
      )
    throw error
  }
  if (!verified.signatureVerified || !verified.signerCertificate)
    return failed('Signature verification failed. Confirm the file and signature with the issuer.')
  const cert = verified.signerCertificate
  const fingerprint = await sha256(cert.toSchema().toBER(false))
  const today = Date.now()
  const current = cert.notBefore.value.getTime() <= today && cert.notAfter.value.getTime() >= today
  const detail = { fingerprint, current, integrity: 'intact' }
  if (pin && fingerprint !== pin)
    return {
      ...failed('The signature uses a different certificate from the one you supplied.'),
      ...detail,
    }
  if (!current)
    return {
      ...failed(
        'The signature matches the bytes, but the certificate is outside its validity period today.',
      ),
      ...detail,
    }
  const chain = await indiaSigner(cert, data.certificates || [])
  return {
    ...(chain ? { chain } : {}),
    state: pin ? 'pinned' : 'intact',
    ...detail,
    message: pin
      ? 'Signed bytes and supplied signer certificate both match. Confirm the certificate came directly from the issuer.'
      : chain
        ? 'The signed bytes match and the certificate path leads to ' + chain.root + '.'
        : 'Signed bytes match the embedded certificate. The signer’s identity is unconfirmed.',
  }
}

// Accept only a complete revision whose sole excluded region is one hex
// Contents value. The PDF reader's interpretation of the pages is out of scope.
function pdfSignature(bytes) {
  const text = new TextDecoder('latin1').decode(bytes)
  const ranges = /\/ByteRange\s*\[\s*0\s+(\d{1,10})\s+(\d{1,10})\s+(\d{1,10})\s*\]/g
  let last,
    count = 0
  for (const entry of text.matchAll(ranges)) {
    if (++count > 32) return { error: unavailable('Too many PDF signature ranges to check.') }
    last = entry
  }
  if (!last)
    return {
      error: /\/ByteRange\b|\/Type\s*\/Sig\b/.test(text)
        ? unavailable('No supported PDF signature range found.')
        : null,
    }
  const [start, end, tail] = last.slice(1).map(Number)
  if (end + tail < bytes.length)
    return {
      error: failed(
        'The PDF has more data after the signed revision. Later changes may be legitimate. Ask the issuer for the final signed version.',
        'appended',
      ),
    }
  if (
    !start ||
    !tail ||
    end + tail !== bytes.length ||
    end <= start + 2 ||
    end - start > 1050000 ||
    !(last.index + last[0].length <= start || last.index >= end) ||
    !/\/Contents\s*$/.test(text.slice(Math.max(0, start - 96), start))
  )
    return { error: failed('The signature does not cover the expected PDF byte ranges.') }
  const gap = text.slice(start, end)
  const context = text.slice(Math.max(0, start - 4096), start) + text.slice(end, end + 4096)
  if (
    !/\/SubFilter\s*\/(?:adbe\.pkcs7\.detached|ETSI\.CAdES\.detached)\b/.test(context) ||
    !/^<[\da-fA-F\s]+>$/.test(gap)
  )
    return {
      error: unavailable('Unsupported PDF signing format. Use a trusted PDF signature validator.'),
    }
  const hex = gap.slice(1, -1).replace(/\s/g, '')
  if (hex.length % 2) return { error: unavailable('Incomplete PDF signature data.') }
  const signature = new Uint8Array(hex.length / 2)
  for (let i = 0; i < signature.length; i++)
    signature[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  const content = new Uint8Array(start + tail)
  content.set(bytes.subarray(0, start))
  content.set(bytes.subarray(end), start)
  return { content: content.buffer, signature, count }
}

export async function signatureCheck(bytes, isPDF, detached, certificate) {
  let pin
  if (certificate) {
    try {
      pin = await signerPin(certificate)
    } catch {
      return failed(
        'Supply one public signer certificate in PEM or DER format. Never use a private key.',
      )
    }
  }
  try {
    if (detached) {
      if (!detached.size || detached.size > 524288)
        return unavailable('Choose a DER .p7s file up to 512 KB.')
      return {
        ...(await cms(new Uint8Array(await detached.arrayBuffer()), bytes.buffer, pin, false)),
        source: 'Detached CMS',
      }
    }
    if (!isPDF)
      return certificate
        ? unavailable('A signer certificate also needs a signature. Add a .p7s file.')
        : null
    const embedded = pdfSignature(bytes)
    if (!embedded.signature) return embedded.error
    return {
      ...(await cms(embedded.signature, embedded.content, pin, true)),
      source: embedded.count > 1 ? 'Last PDF signature only' : 'PDF signature',
    }
  } catch {
    return unavailable(
      'This signature could not be read or verified. Use an issuer-approved validator.',
    )
  }
}
