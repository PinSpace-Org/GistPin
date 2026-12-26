import type { Metadata } from 'next';
import { MessageCheck } from '@/components/check/MessageCheck';

export const metadata: Metadata = {
  title: 'GistPin · Check a forwarded message',
  description:
    'Paste a forwarded local update. See whether its wording is current, corrected or altered.',
};
export default function CheckPage() {
  return <MessageCheck />;
}
