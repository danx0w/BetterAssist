// Shows better assist's phone notifications and opens the app when one is tapped. Push only: nothing is cached.
self.addEventListener('push', (event) => {
  const message = event.data ? event.data.json() : { title: 'better assist', body: '' }
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body, tag: message.tag, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: message.url || '/' },
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const open = windows.find((client) => client.url.startsWith(self.location.origin))
    return open ? open.focus().then((client) => client.navigate(url)) : self.clients.openWindow(url)
  }))
})
