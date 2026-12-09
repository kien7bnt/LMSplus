import React from 'react';
import { OutcomesUpdatingPanel } from '../../ui';

export const CurriculumPloMatrixPanel: React.FC<{
  curriculumId?: string;
  onChanged?: () => void;
}> = () => <OutcomesUpdatingPanel title="Chuẩn đầu ra khung chương trình" />;
