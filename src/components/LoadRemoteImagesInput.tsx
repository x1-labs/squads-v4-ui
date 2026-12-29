import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import { useLoadRemoteImages } from '@/hooks/useSettings';

const LoadRemoteImagesInput = () => {
  const { loadRemoteImages, setLoadRemoteImages } = useLoadRemoteImages();

  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id="load-remote-images"
        checked={loadRemoteImages}
        onCheckedChange={(checked) => setLoadRemoteImages.mutate(checked === true)}
      />
      <Label htmlFor="load-remote-images">Load token and validator images from the internet</Label>
    </div>
  );
};

export default LoadRemoteImagesInput;
