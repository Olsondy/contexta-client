import navigation from '@/custom-tab-bar/navigation.json'

// uni-app gives TS modules their own chunk. Sharing JSON directly between a page
// and its children can merge the page registration into the shared data chunk.
export default navigation
