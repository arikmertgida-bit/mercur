import { ArrowUpRightOnBox } from "@medusajs/icons"
import type { MetadataType } from "@medusajs/types"
import { Badge, Container, Heading, IconButton } from "@medusajs/ui"
import type { Permission } from "@mercurjs/dashboard-sdk"
import { PermissionAction } from "@mercurjs/dashboard-shared"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

type MetadataSectionProps = {
  data: { metadata?: MetadataType }
  href?: string
  /** The permission of the route `href` opens. */
  permission?: Permission
}

export const MetadataSection = ({
  data,
  href = "metadata/edit",
  permission,
}: MetadataSectionProps) => {
  const { t } = useTranslation()

  if (!data) {
    return null
  }

  if (!("metadata" in data)) {
    return null
  }

  const numberOfKeys = data.metadata ? Object.keys(data.metadata).length : 0

  return (
    <Container className="flex items-center justify-between">
      <div className="flex items-center gap-x-3">
        <Heading level="h2">{t("metadata.header")}</Heading>
        <Badge size="2xsmall" rounded="full">
          {t("metadata.numberOfKeys", {
            count: numberOfKeys,
          })}
        </Badge>
      </div>
      <PermissionAction permission={permission}>
        <IconButton
          size="small"
          variant="transparent"
          className="text-ui-fg-muted hover:text-ui-fg-subtle"
          aria-label={t("metadata.edit.header")}
          asChild
        >
          <Link to={href}>
            <ArrowUpRightOnBox />
          </Link>
        </IconButton>
      </PermissionAction>
    </Container>
  )
}
