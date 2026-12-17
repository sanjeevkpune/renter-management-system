import { Capacitor } from '@capacitor/core'

/**
 * In the Android app, show a phone notification on the reminder day (the 5th
 * unless changed in Settings) at 8:15 PM, just after the automatic reminder
 * emails, to WhatsApp the renters who have no email. Free: it is scheduled on
 * the phone itself.
 */
export async function scheduleMonthlyCheck() {
  if (!Capacitor.isNativePlatform()) return
  try {
    const { loadSettings } = await import('./supabase')
    const s = await loadSettings()
    const day = Number(s.auto_reminder_day || 5)
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const perm = await LocalNotifications.requestPermissions()
    if (perm.display !== 'granted') return
    await LocalNotifications.cancel({ notifications: [{ id: 6 }] })
    await LocalNotifications.schedule({
      notifications: [
        {
          id: 6,
          title: 'Rent check',
          body: 'Some renters may not have paid yet. Open Rentals to see who and send WhatsApp reminders to those without email.',
          schedule: { on: { day, hour: 20, minute: 15 }, allowWhileIdle: true },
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
