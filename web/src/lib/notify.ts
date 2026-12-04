import { Capacitor } from '@capacitor/core'

/**
 * In the Android app, show a phone notification on the 6th of every month at
 * 10 AM ("check who hasn't paid"). Free: it is scheduled on the phone itself.
 */
export async function scheduleMonthlyCheck() {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const perm = await LocalNotifications.requestPermissions()
    if (perm.display !== 'granted') return
    await LocalNotifications.cancel({ notifications: [{ id: 6 }] })
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 6,
          title: 'Rent check',
          body: 'Rent was due on the 5th. Open Rentals to see who has not paid and send reminders.',
          schedule: { on: { day: 6, hour: 10, minute: 0 }, allowWhileIdle: true },
          extra: { route: '/bills?unpaid=1' },
        },
      ],
    })
    LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
      const route = e.notification.extra?.route as string | undefined
      if (route) window.location.hash = '#' + route
    })
  } catch (e) {
    console.warn('Could not schedule the monthly rent check', e)
  }
}
