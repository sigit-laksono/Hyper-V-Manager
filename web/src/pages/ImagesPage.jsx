import { useEffect } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Skeleton } from '@astryxdesign/core/Skeleton';
import { Text } from '@astryxdesign/core/Text';
import { HardDrive, Plus, RefreshCw, Settings } from 'lucide-react';
import { fmtBytes, fmtDateTime } from '../format.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const selectImages = (state) => state.images;

function imageDescription(image) {
  const parts = [];
  if (Number(image.sizeBytes) > 0) parts.push(fmtBytes(image.sizeBytes));
  if (image.updatedAt) parts.push(`Modified ${fmtDateTime(image.updatedAt)}`);
  return parts.join(' · ');
}

export default function ImagesPage() {
  const images = useStoreSelector(selectImages);
  const imagePath = images.imagePath || '';

  useEffect(() => {
    if (!images.loaded && !images.loading && !images.error) store.loadImages();
  }, [images.loaded, images.loading, images.error]);

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <Heading level={1}>Images</Heading>
        <HStack gap={2}>
          <IconButton
            label="Reload images"
            tooltip="Reload images"
            icon={<RefreshCw size={16} />}
            variant="ghost"
            size="sm"
            isLoading={images.loading}
            onClick={() => store.loadImages()}
          />
          <Button
            label="Create VM"
            variant="primary"
            size="sm"
            icon={<Plus size={16} />}
            onClick={() => store.openCreateModal()}
          />
        </HStack>
      </HStack>

      <Card padding={5}>
        <VStack gap={4}>
          <VStack gap={1}>
            <Text weight="medium">Image library</Text>
            {imagePath ? (
              <Text type="supporting" className="mono" maxLines={2}>
                {imagePath}
              </Text>
            ) : (
              <HStack gap={3} vAlign="center" wrap="wrap">
                <Text type="supporting">
                  Set a storage root in Settings to enable the image library.
                </Text>
                <Button
                  label="Open Settings"
                  variant="secondary"
                  size="sm"
                  icon={<Settings size={16} />}
                  onClick={() => store.navigate('settings')}
                />
              </HStack>
            )}
          </VStack>

          {images.error ? (
            <Banner
              status="error"
              title={images.error}
              endContent={
                <Button
                  label="Retry"
                  variant="ghost"
                  size="sm"
                  onClick={() => store.loadImages()}
                />
              }
            />
          ) : null}

          {images.loading && !images.loaded ? (
            <VStack gap={3} className="images-skeleton" aria-label="Loading images">
              {[0, 1, 2].map((i) => (
                <HStack key={i} gap={3} vAlign="center">
                  <Skeleton width={16} height={16} radius={2} index={i} />
                  <VStack gap={1} className="images-skeleton-text">
                    <Skeleton width={180} height={14} index={i + 1} />
                    <Skeleton width={220} height={10} index={i + 2} />
                  </VStack>
                  <HStack className="images-skeleton-action">
                    <Skeleton width={64} height={28} radius={2} index={i + 3} />
                  </HStack>
                </HStack>
              ))}
            </VStack>
          ) : images.list.length === 0 ? (
            <EmptyState
              title="No images found"
              description="Place a .vhdx image in the Images folder, then reload this page."
              icon={<HardDrive size={24} />}
              isCompact
            />
          ) : (
            <List hasDividers>
              {images.list.map((image) => (
                <ListItem
                  key={image.id}
                  label={image.name}
                  description={imageDescription(image)}
                  startContent={<HardDrive size={16} className="image-row-icon" aria-hidden="true" />}
                  endContent={
                    <Button
                      label="Deploy"
                      variant="secondary"
                      size="sm"
                      onClick={() => store.openCreateModal(image.id)}
                    />
                  }
                />
              ))}
            </List>
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
