import { Container, Heading, StatusBadge, Text } from "@medusajs/ui";
import { useTranslation } from "react-i18next";

import {
  SingleColumnPageSkeleton,
  SingleColumnPage,
  getActiveIntlLocale,
  useRequiredParam,
} from "@mercurjs/dashboard-shared";
import { REVIEW_REFERENCE_LABEL_KEYS, useReview, ReviewDTO } from "../../../hooks/api/reviews";

const ratingColor = (rating: number) => {
  if (rating >= 4) return "green" as const;
  if (rating >= 3) return "orange" as const;
  return "red" as const;
};

const formatDateTime = (value: string | Date): string =>
  new Date(value).toLocaleDateString(getActiveIntlLocale(), {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const ReviewGeneralSection = ({ review }: { review: ReviewDTO }) => {
  const { t } = useTranslation();
  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading>{review.id}</Heading>
        <div className="flex items-center gap-x-2">
          <StatusBadge color={ratingColor(review.rating)}>
            {review.rating} / 5
          </StatusBadge>
        </div>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("reviews.columns.reference")}
        </Text>
        <Text size="small" leading="compact">
          {t(REVIEW_REFERENCE_LABEL_KEYS[review.reference])}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("reviews.columns.customerNote")}
        </Text>
        <Text size="small" leading="compact">
          {review.customer_note || "-"}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-start px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("reviews.columns.sellerNote")}
        </Text>
        <Text size="small" leading="compact">
          {review.seller_note || "-"}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.createdAt")}
        </Text>
        <Text size="small" leading="compact">
          {formatDateTime(review.created_at)}
        </Text>
      </div>
      <div className="text-ui-fg-subtle grid grid-cols-2 items-center px-6 py-4">
        <Text size="small" leading="compact" weight="plus">
          {t("fields.updatedAt")}
        </Text>
        <Text size="small" leading="compact">
          {formatDateTime(review.updated_at)}
        </Text>
      </div>
    </Container>
  );
};

export const ReviewDetailPage = () => {
  const id = useRequiredParam("id");

  const { review, isLoading, isError, error } = useReview(id);

  if (isError) {
    throw error;
  }

  if (isLoading || !review) {
    return <SingleColumnPageSkeleton sections={1} />;
  }

  return (
    <SingleColumnPage showMetadata>
      <ReviewGeneralSection review={review} />
    </SingleColumnPage>
  );
};

export default ReviewDetailPage;

export const handle = {
  permissions: "reviews:view",
};
