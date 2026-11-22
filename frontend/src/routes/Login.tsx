import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Field, FieldLabel } from '@ui-sdk/react/field'
import {
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from '@ui-sdk/react/password-input'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ApiError } from '@/lib/api'
import { useLogin } from '@/lib/hooks'

export default function LoginPage() {
  const [password, setPassword] = useState('')
  const login = useLogin()

  const error = login.error instanceof ApiError ? login.error.message : null

  return (
    <div className="flex min-h-svh items-center justify-center bg-background px-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-lg">mediaLab</CardTitle>
          <CardDescription>Sign in to generate and browse images.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              login.mutate(password)
            }}
          >
            <Field name="password">
              <FieldLabel>Password</FieldLabel>
              <PasswordInput
                name="password"
                value={password}
                onValueChange={(next) => setPassword(next)}
              >
                <PasswordInputControl autoFocus />
                <PasswordInputToggle aria-label="Show password">
                  {(state) =>
                    state.visible ? (
                      <EyeOff aria-hidden="true" />
                    ) : (
                      <Eye aria-hidden="true" />
                    )
                  }
                </PasswordInputToggle>
              </PasswordInput>
            </Field>

            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <Button type="submit" disabled={!password || login.isPending}>
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
