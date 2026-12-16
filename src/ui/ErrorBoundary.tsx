import { Component, type ReactNode } from 'react'
import { withTranslation, type WithTranslation } from 'react-i18next'
import { go } from '../hooks/useHash'

class EB extends Component<WithTranslation & { children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  render() {
    const { t } = this.props
    if (!this.state.err) return this.props.children
    return (
      <div className="error">
        <h2>{t('errorTitle')}</h2><p>{t('errorBody')}</p>
        <button className="cta" onClick={() => location.reload()}>{t('reload')}</button>
        <button className="ghost" onClick={() => { this.setState({ err: false }); go('#works') }}>{t('ui:works')}</button>
      </div>
    )
  }
}
export default withTranslation('system')(EB)
