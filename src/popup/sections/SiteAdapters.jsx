import PropTypes from 'prop-types'
import { VideoSummarySettings } from './VideoSummarySettings.jsx'
import { Switch } from '../../components/ui/Switch.jsx'

const siteDisplayNames = {
  bilibili: 'Bilibili',
  github: 'GitHub',
  gitlab: 'GitLab',
  quora: 'Quora',
  reddit: 'Reddit',
  youtube: 'YouTube',
  zhihu: 'Zhihu',
  stackoverflow: 'Stack Overflow',
  juejin: 'Juejin',
  'mp.weixin.qq': 'WeChat MP',
  followin: 'Followin',
  arxiv: 'arXiv',
}

SiteAdapters.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

export function SiteAdapters({ config, updateConfig }) {
  return (
    <div className="cgb-settings-stack">
      <section className="cgb-card">
        <div className="cgb-settings-list">
          {config.siteAdapters.map((key) => (
            <Switch
              key={key}
              label={siteDisplayNames[key] || key}
              checked={config.activeSiteAdapters.includes(key)}
              onChange={(e) => {
                const checked = e.target.checked
                const activeSiteAdapters = config.activeSiteAdapters.filter((i) => i !== key)
                if (checked) activeSiteAdapters.push(key)
                updateConfig({ activeSiteAdapters })
              }}
            />
          ))}
        </div>
      </section>
      <VideoSummarySettings config={config} updateConfig={updateConfig} />
    </div>
  )
}
