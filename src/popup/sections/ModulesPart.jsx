import { useTranslation } from 'react-i18next'
import PropTypes from 'prop-types'
import { Tabs } from '../../components/ui/Tabs.jsx'
import { SelectionTools } from './SelectionTools'
import { SiteAdapters } from './SiteAdapters'

ModulesPart.propTypes = {
  config: PropTypes.object.isRequired,
  updateConfig: PropTypes.func.isRequired,
}

export function ModulesPart({ config, updateConfig }) {
  const { t } = useTranslation()

  const items = [
    {
      id: 'selection-tools',
      label: t('Selection Tools'),
      content: <SelectionTools config={config} updateConfig={updateConfig} />,
    },
    {
      id: 'site-adapters',
      label: t('Sites'),
      content: <SiteAdapters config={config} updateConfig={updateConfig} />,
    },
  ]

  return <Tabs ariaLabel={t('Web tools')} items={items} variant="pills" />
}
