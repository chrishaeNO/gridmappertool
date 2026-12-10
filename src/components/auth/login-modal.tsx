'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/auth-context';
import { useToast } from '@/hooks/use-toast';
import { Loader2 } from 'lucide-react';

const signInSchema = z.object({
  name: z.string().max(50).optional(),
  email: z.string().email('Skriv inn en gyldig e-postadresse.'),
  password: z.string().min(1, 'Skriv inn passordet ditt.').max(128),
});
const signUpSchema = signInSchema.extend({
  name: z.string().trim().min(1, 'Skriv inn navnet ditt.').max(50),
  password: z.string().min(8, 'Bruk minst 8 tegn.').max(128)
    .regex(/[a-z]/, 'Passordet må inneholde en liten bokstav (a–z).')
    .regex(/[A-Z]/, 'Passordet må inneholde en stor bokstav (A–Z).')
    .regex(/\d/, 'Passordet må inneholde et tall.'),
});

type FormData = z.infer<typeof signInSchema>;
type LoginModalProps = { open: boolean; onOpenChange: (open: boolean) => void; onSuccess?: () => void; title?: string; description?: string };

export default function LoginModal({ open, onOpenChange, onSuccess, title = 'Logg inn for å fortsette', description = 'Lagre kartene dine og del dem med personellet.' }: LoginModalProps) {
  const [isSignUp, setIsSignUp] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const form = useForm<FormData>({ resolver: zodResolver(isSignUp ? signUpSchema : signInSchema), defaultValues: { name: '', email: '', password: '' } });
  const { login, register } = useAuth();
  const { toast } = useToast();
  const submit = async (data: FormData) => {
    setIsLoading(true);
    try {
      if (isSignUp) await register(data.email, data.password, data.name?.trim());
      else await login(data.email, data.password);
      onSuccess?.(); onOpenChange(false);
      form.reset();
    } catch (error) {
      toast({ variant: 'destructive', title: isSignUp ? 'Kunne ikke opprette konto' : 'Innloggingen mislyktes', description: error instanceof Error ? error.message : 'Kontroller opplysningene og prøv igjen.' });
    } finally { setIsLoading(false); }
  };
  return (
    <Dialog open={open} onOpenChange={value => { if (!isLoading) onOpenChange(value); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
        <Form {...form}><form onSubmit={form.handleSubmit(submit)} className="space-y-4">
          {isSignUp && <FormField control={form.control} name="name" render={({ field }) => <FormItem><FormLabel>Navn</FormLabel><FormControl><Input autoComplete="name" maxLength={50} disabled={isLoading} {...field} /></FormControl><FormMessage /></FormItem>} />}
          <FormField control={form.control} name="email" render={({ field }) => <FormItem><FormLabel>E-post</FormLabel><FormControl><Input type="email" autoComplete="email" placeholder="navn@firma.no" disabled={isLoading} {...field} /></FormControl><FormMessage /></FormItem>} />
          <FormField control={form.control} name="password" render={({ field }) => <FormItem><FormLabel>Passord</FormLabel><FormControl><Input type="password" autoComplete={isSignUp ? 'new-password' : 'current-password'} disabled={isLoading} {...field} /></FormControl>{isSignUp && <FormDescription>Minst 8 tegn, med stor bokstav, liten bokstav og tall.</FormDescription>}<FormMessage /></FormItem>} />
          <Button type="submit" className="w-full" disabled={isLoading}>{isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{isSignUp ? 'Opprett konto og fortsett' : 'Logg inn'}</Button>
          <Button type="button" variant="ghost" className="w-full text-sm" disabled={isLoading} onClick={() => { setIsSignUp(value => !value); form.clearErrors(); }}>{isSignUp ? 'Har du konto? Logg inn' : 'Ny bruker? Opprett konto'}</Button>
        </form></Form>
      </DialogContent>
    </Dialog>
  );
}
