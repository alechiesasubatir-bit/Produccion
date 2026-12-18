// Apps Script «subir-drive»: guarda (o reemplaza) un PDF en una carpeta de Drive.
// Corre como el dueño del Drive. Lo llama la Edge Function subir-drive de Supabase.
// Requiere el servicio avanzado «Drive API» (v2, identificador Drive) y la propiedad de script CLAVE.

// Solo se escribe en estas carpetas, aunque el pedido diga otra.
const CARPETAS_OK = [
  '1AN0qKNvR4OQ8LQQ99hzOT3EVhaN45MX_', // FABRICACION
  '1UdZTyeS3TOscpn9an9iV2ftnfSixDNEz', // ENVASADO
  '14orXq8yoJ4tREiUmE5kT73iNWdBwExo0', // FRACCIONADO
  '1sgEPmXX2AgQ8nsRfaZSIpQFcWFiT2z3Z', // TERMINADAS
]
// PRODUCCION COMPROBANTES: solo para las etiquetas de pallet, que van a ETIQUETAS/<AAAA-MM-DD> adentro.
const RAIZ = '1_OoUr71haP3fz-slJA-l1NEAPpvBTuRn'

// La subcarpeta `nombre` dentro de `padreId`; si no existe, la crea. Con lock: dos subidas a la vez no
// crean dos carpetas del mismo día.
function subcarpeta(padreId, nombre) {
  const lock = LockService.getScriptLock()
  lock.waitLock(30000)
  try {
    const hay = DriveApp.getFolderById(padreId).getFoldersByName(nombre)
    if (hay.hasNext()) return hay.next().getId()
    return DriveApp.getFolderById(padreId).createFolder(nombre).getId()
  } finally {
    lock.releaseLock()
  }
}

// Las etiquetas: la ruta solo puede ser ['ETIQUETAS', 'AAAA-MM-DD'] dentro de la raíz.
function carpetaDestino(p) {
  if (p.ruta == null) return CARPETAS_OK.indexOf(p.carpeta) >= 0 ? p.carpeta : null
  const r = p.ruta
  if (p.carpeta !== RAIZ || !Array.isArray(r) || r.length !== 2 || r[0] !== 'ETIQUETAS' || !/^\d{4}-\d{2}-\d{2}$/.test(r[1])) return null
  return subcarpeta(subcarpeta(RAIZ, r[0]), r[1])
}

function responder(r) {
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON)
}

// Un PDF que ya está en la carpeta: se le reemplaza el contenido (mismo id y mismo link).
function reemplazar(id, blob) {
  const f = Drive.Files.update({}, id, blob)
  return responder({ ok: true, id: f.id, url: f.alternateLink || 'https://drive.google.com/file/d/' + f.id + '/view' })
}

function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents)
    const k = PropertiesService.getScriptProperties().getProperty('CLAVE')
    if (!k || p.clave !== k) return responder({ ok: false, error: 'clave' })
    if (typeof p.envio !== 'string' || !/^[0-9a-f-]{36}$/i.test(p.envio)) return responder({ ok: false, error: 'envio' })
    if (typeof p.nombre !== 'string' || !/\.pdf$/i.test(p.nombre)) return responder({ ok: false, error: 'nombre' })
    if (!p.pdf) return responder({ ok: false, error: 'pdf' })
    // al final: puede crear las carpetas de las etiquetas, solo con un pedido válido
    const carpeta = carpetaDestino(p)
    if (!carpeta) return responder({ ok: false, error: 'carpeta' })

    const blob = Utilities.newBlob(Utilities.base64Decode(p.pdf), 'application/pdf', p.nombre)

    // Si ya hay un archivo, se reemplaza el contenido (mismo link). Si no se puede
    // (borrado, no es PDF, no está en la carpeta pedida, sin acceso), se sigue como si no hubiera.
    if (p.drive_id) {
      try {
        const viejo = Drive.Files.get(p.drive_id)
        const enCarpeta = (viejo.parents || []).some((x) => x.id === carpeta)
        const enPapelera = viejo.labels && viejo.labels.trashed
        if (enCarpeta && viejo.mimeType === 'application/pdf' && !enPapelera) {
          return reemplazar(p.drive_id, blob)
        }
      } catch (err) {
        // sigue abajo
      }
    }

    // Una subida anterior de esta misma fila pudo crear el archivo sin que se llegara a anotar su id
    // (se cortó la conexión, se cerró la pestaña): cada archivo lleva el id de su fila en una propiedad privada.
    const previos = Drive.Files.list({
      q:
        "properties has { key='envio' and value='" + p.envio + "' and visibility='PRIVATE' } and '" +
        carpeta + "' in parents and trashed = false",
    })
    if (previos.items && previos.items.length > 0) return reemplazar(previos.items[0].id, blob)

    const nuevo = Drive.Files.insert(
      {
        title: p.nombre,
        parents: [{ id: carpeta }],
        mimeType: 'application/pdf',
        properties: [{ key: 'envio', value: p.envio, visibility: 'PRIVATE' }],
      },
      blob,
    )
    return responder({ ok: true, id: nuevo.id, url: nuevo.alternateLink || 'https://drive.google.com/file/d/' + nuevo.id + '/view' })
  } catch (err) {
    return responder({ ok: false, error: String(err) })
  }
}
