import Icon from './Icon'
import { t, usePrefs } from '../lib/prefs'

/** Language and simple mode, saved on this phone or computer only. */
export default function PrefsCard() {
  const { lang, simple, setLang, setSimple } = usePrefs()
  return (
    <div className="card stack">
      <div>
        <p className="muted small">{t('Saved on this phone or computer only, so each family member can choose their own.')}</p>
      </div>
      <div className="field" role="group" aria-label={t('Language')}>
        <span className="field-label">{t('Language')}</span>
        <div className="tabs" style={{ width: '100%' }}>
          <button type="button" aria-pressed={lang === 'en'} className={lang === 'en' ? 'tab active' : 'tab'} style={{ flex: 1 }} onClick={() => setLang('en')}>
            English
          </button>
          <button type="button" aria-pressed={lang === 'hi'} className={lang === 'hi' ? 'tab active' : 'tab'} style={{ flex: 1 }} onClick={() => setLang('hi')}>
            हिंदी
          </button>
        </div>
      </div>
      <label className={simple ? 'toggle on' : 'toggle'} style={{ alignSelf: 'flex-start' }}>
        <input type="checkbox" checked={simple} onChange={(e) => setSimple(e.target.checked)} />
        <Icon name={simple ? 'check' : 'grid'} size={16} />
        {t('Simple mode: big buttons and larger text')}
      </label>
      {lang === 'hi' && <p className="muted small">{t('Bills, receipts and messages sent to renters stay in English.')}</p>}
    </div>
  )
}
