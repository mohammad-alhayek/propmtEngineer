import { PlannedPage } from '../components/PlannedPage';

export default function Library() {
  return (
    <PlannedPage
      title="Prompt Library"
      description="Keep the prompts worth reusing, organized and searchable."
      phase={6}
      icon="library"
      features={[
        'Create, edit, delete, categorize, tag, and favorite prompts',
        'Search, filter, and copy',
        'Reuse in Projects or the Playground',
        'View saved results without any new API call',
      ]}
    />
  );
}
