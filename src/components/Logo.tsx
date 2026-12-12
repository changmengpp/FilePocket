import {
  AppWindow,
  Archive,
  Code2,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Play,
  Presentation,
  Sheet,
  type LucideIcon,
} from 'lucide-react';
import filePocketIcon from '../assets/filepocket-icon.png';

const ICONS: Record<string, LucideIcon> = {
  doc: FileText,
  sheet: Sheet,
  slides: Presentation,
  pdf: FileText,
  image: ImageIcon,
  code: Code2,
  archive: Archive,
  app: AppWindow,
  media: Play,
  other: FileIcon,
};

export function CategoryIcon({ category, size = 24, strokeWidth = 1.7 }: { category: string; size?: number; strokeWidth?: number }) {
  const Icon = ICONS[category] || FileIcon;
  return <Icon size={size} strokeWidth={strokeWidth} />;
}

export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <img
      src={filePocketIcon}
      width={size}
      height={size}
      alt=""
      className="logo-mark"
      draggable={false}
    />
  );
}
