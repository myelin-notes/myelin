import type { ThemeDecor, ThemeSlotProps } from '../registry';
import './christmas.css';
import { ChristmasTagsStage } from './village';

function TagsSlot({ open, bar, list }: ThemeSlotProps['sidebar.tags']) {
  return (
    <div className="xmas-tags flex flex-col">
      <ChristmasTagsStage open={open}>{list}</ChristmasTagsStage>
      {bar}
    </div>
  );
}

const decor: ThemeDecor = { slots: { 'sidebar.tags': TagsSlot } };

export default decor;
