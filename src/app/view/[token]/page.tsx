import { PublishedView } from '@/collab/client/PublishedView';

export default async function ViewPage({ params }: { params: Promise<{ token: string }> }) {
  return <PublishedView token={(await params).token} />;
}
