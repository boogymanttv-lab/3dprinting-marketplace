'use client'

import { useEffect } from 'react'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Container } from '@/components/ui/Layout'
import { ErrorState } from '@/components/ui/States'

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <Container className="py-20">
      <ErrorState
        title="Нещо се обърка"
        description="Страницата не успя да се зареди. Опитай отново след малко."
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button variant="primary" onClick={reset}>Опитай отново</Button>
            <ButtonLink href="/" variant="secondary">Към началото</ButtonLink>
          </div>
        }
      />
    </Container>
  )
}
