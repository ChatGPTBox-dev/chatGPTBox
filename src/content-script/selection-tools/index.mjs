import {
  ArrowSwitchIcon,
  CodeIcon,
  CommentDiscussionIcon,
  LightBulbIcon,
  NoteIcon,
  PencilIcon,
  RowsIcon,
  SmileyIcon,
} from '@primer/octicons-react'
import { selectionToolPrompts } from './prompts.mjs'

export const config = {
  explain: {
    icon: <LightBulbIcon />,
    label: 'Explain',
    description: 'Explain the selected text simply',
    genPrompt: selectionToolPrompts.explain,
  },
  translate: {
    icon: <ArrowSwitchIcon />,
    label: 'Translate',
    description: 'Translate into your preferred language',
    genPrompt: selectionToolPrompts.translate,
  },
  translateToEn: {
    icon: <ArrowSwitchIcon />,
    label: 'Translate (To English)',
    description: 'Translate the selected text into English',
    genPrompt: selectionToolPrompts.translateToEn,
  },
  translateToZh: {
    icon: <ArrowSwitchIcon />,
    label: 'Translate (To Chinese)',
    description: 'Translate the selected text into Chinese',
    genPrompt: selectionToolPrompts.translateToZh,
  },
  translateBidi: {
    icon: <ArrowSwitchIcon />,
    label: 'Translate (Bidirectional)',
    description: 'Translate between your language and English',
    genPrompt: selectionToolPrompts.translateBidi,
  },
  summary: {
    icon: <NoteIcon />,
    label: 'Summary',
    description: 'Summarize the key points',
    genPrompt: selectionToolPrompts.summary,
  },
  polish: {
    icon: <PencilIcon />,
    label: 'Polish',
    description: 'Improve clarity without changing meaning',
    genPrompt: selectionToolPrompts.polish,
  },
  sentiment: {
    icon: <SmileyIcon />,
    label: 'Sentiment Analysis',
    description: 'Identify the emotional tone',
    genPrompt: selectionToolPrompts.sentiment,
  },
  divide: {
    icon: <RowsIcon />,
    label: 'Divide Paragraphs',
    description: 'Split the text into readable paragraphs',
    genPrompt: selectionToolPrompts.divide,
  },
  code: {
    icon: <CodeIcon />,
    label: 'Code Explain',
    description: 'Explain how the selected code works',
    genPrompt: selectionToolPrompts.code,
  },
  ask: {
    icon: <CommentDiscussionIcon />,
    label: 'Ask',
    description: 'Answer a question about the selected text',
    genPrompt: selectionToolPrompts.ask,
  },
}
