// Service worker de Control de Producción.
// · NO guarda nada en caché: la app siempre va a la red, así no se rompe el aviso de actualización
//   (version.json) ni la recarga con ?v= de index.html/404.html.
// · Recibe las notificaciones push (alertas, Pausa General/Arranque, órdenes terminadas/liberadas)
//   y al tocarlas abre la app o trae al frente la ventana que ya estaba abierta.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Sin manejador de 'fetch' a propósito: cada pedido va directo a la red (Chrome ya no lo exige para instalar).

const RAIZ = new URL('./', self.registration.scope).href

self.addEventListener('push', (e) => {
  let aviso = {}
  try {
    aviso = e.data ? e.data.json() : {}
  } catch {
    aviso = { cuerpo: e.data ? e.data.text() : '' }
  }
  const titulo = aviso.titulo || 'Control de Producción'
  e.waitUntil(
    self.registration.showNotification(titulo, {
      body: aviso.cuerpo || '',
      tag: aviso.tag || undefined,
      renotify: !!aviso.tag,
      icon: RAIZ + 'iconos/icono-192.png',
      data: { url: aviso.url ? new URL(aviso.url, RAIZ).href : RAIZ },
    }),
  )
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const destino = (e.notification.data && e.notification.data.url) || RAIZ
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      const abierta = ventanas.find((v) => v.url.startsWith(RAIZ))
      if (abierta) return abierta.focus()
      return self.clients.openWindow(destino)
    }),
  )
})
