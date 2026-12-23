import { useEffect } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { HardDrive, Plus, RefreshCw } from 'lucide-react';
import { fmtBytes, fmtDateTime } from '../format.js';
import { store } from '../store.js';
import { useStoreSelector } from '../components/useStoreState.js';

const selectImages = (state) => state.images;

export default function ImagesPage() {
  const images = useStoreSelector(selectImages);

  useEffect(() => {
    if (!images.loaded && !images.loading && !images.error) store.loadImages();
  }, [images.loaded, images.loading, images.error]);

  return (
    <VStack gap={5}>
      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
        <VStack gap={1}>
          <Heading level={1}>Images</Heading>
          <Text type="supporting">
            Disk images available for new virtual machines.
          </Text>
        </VStack>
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
            icon={<Plus size={16} />}
            onClick={() => store.openCreateModal()}
          />
        </HStack>
      </HStack>

      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={1}>
            <Text weight="medium">Image library</Text>
            <Text type="supporting" className="mono" maxLines={2}>
              {images.imagePath || 'Set a storage root in Settings to enable the image library.'}
            </Text>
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
            <HStack gap={2} vAlign="center">
              <Spinner size="sm" aria-label="Loading images" />
              <Text type="supporting">Loading images…</Text>
            </HStack>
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
                  description={`${image.path} · ${fmtBytes(image.sizeBytes)}${image.updatedAt ? ` · ${fmtDateTime(image.updatedAt)}` : ''}`}
                  startContent={<HardDrive size={18} />}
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
