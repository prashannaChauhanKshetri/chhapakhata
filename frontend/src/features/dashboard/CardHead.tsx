import { Anchor, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** A dashboard card's title, one line under it, and an orange link on the right. */
export function CardHead({
  title,
  description,
  link,
  right,
}: {
  title: string;
  description?: ReactNode;
  link?: { to: string; label: string };
  right?: ReactNode;
}) {
  return (
    <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap" mb="md">
      <div style={{ minWidth: 0 }}>
        <Text fw={600} size="md">
          {title}
        </Text>
        {description && (
          <Text size="sm" c="dimmed" mt={2}>
            {description}
          </Text>
        )}
      </div>
      {right}
      {link && (
        <Anchor
          component={Link}
          to={link.to}
          size="sm"
          c="orange.8"
          fw={500}
          style={{ flexShrink: 0 }}
        >
          {link.label}
        </Anchor>
      )}
    </Group>
  );
}
