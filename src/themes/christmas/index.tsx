import { folderIconStyle } from '@/pages/library/explorer/folder-colors';
import type { ThemeDecor, ThemeSlotProps } from '../registry';
import './christmas.css';
import { ChristmasLights, ChristmasSnow } from './atmosphere';
import { ChristmasDivider, HouseGlyph } from './glyphs';
import { ChristmasTagsStage } from './village';

function TagsSlot({ open, bar, list }: ThemeSlotProps['sidebar.tags']) {
  return (
    <div className="xmas-tags flex flex-col">
      <ChristmasTagsStage open={open}>{list}</ChristmasTagsStage>
      {bar}
    </div>
  );
}

const decor: ThemeDecor = {
  slots: {
    'sidebar.tags': TagsSlot,
    'sidebar.decor': ChristmasSnow,
    'tabbar.decor': () => (
      <>
        <ChristmasLights />
        <ChristmasSnow />
      </>
    ),
    'folder.glyph': ({ folder, open, className }) => (
      <HouseGlyph
        lit={open}
        className={className}
        style={folder.color ? folderIconStyle(folder.color) : undefined}
      />
    ),
    'home.titleAccent': ChristmasDivider,
  },
};

export default decor;
