import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { budgetService } from '../../services/budget.service';
import { BudgetCategory } from '../../types';
import { TextField } from '../../components/ui';
import FormModal from './FormModal';
import { useAuth } from '../../context/AuthContext';
import { createOrQueue } from '../../offline/createOrQueue';
import { useConnectivity } from '../../offline/connectivity';
import { newId } from '../../offline/uuid';
import { formatMoney } from '../../utils/currency';
import { errorMessage, invalidateBudget } from './shared';

interface Props {
  visible: boolean;
  budgetId: string;
  /** Category being renamed; null/undefined creates a new one. */
  category?: Pick<BudgetCategory, 'id' | 'name'> | null;
  onClose: () => void;
}

export default function CategoryNameModal({ visible, budgetId, category, onClose }: Props) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { online } = useConnectivity();
  // One id per opened form: saving again after a lost answer must not create a second category.
  const clientId = useRef(newId());
  const isEditing = !!category;
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setName(category?.name ?? '');
      setError(null);
      clientId.current = newId();
    }
  }, [visible, category]);

  const mutation = useMutation({
    mutationFn: async (trimmed: string) => {
      if (isEditing) return { queued: false as const, data: await budgetService.updateCategory(category!.id, { name: trimmed }) };
      const body = { name: trimmed, id: clientId.current };
      return createOrQueue({
        kind: 'budget-category',
        url: `/budget/${budgetId}/categories`,
        userId: user?.id,
        body,
        label: trimmed,
        send: () => budgetService.addCategory(budgetId, body),
      });
    },
    onSuccess: (result) => {
      if (result.queued) Alert.alert('Guardado en el teléfono', 'Se enviará cuando haya conexión.');
      else invalidateBudget(qc);
      onClose();
    },
    onError: (err: any) => Alert.alert('Error', errorMessage(err)),
  });

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Ingresa un nombre.');
      return;
    }
    setError(null);
    mutation.mutate(trimmed);
  };

  return (
    <FormModal
      visible={visible}
      title={isEditing ? 'Renombrar categoría' : 'Nueva categoría'}
      submitLabel={isEditing || online ? 'Guardar' : 'Guardar en el teléfono'}
      submitting={mutation.isPending}
      onSubmit={submit}
      onClose={onClose}
    >
      <TextField
        label="Nombre"
        accessibilityLabel="Nombre de la categoría"
        icon="pricetag-outline"
        value={name}
        onChangeText={setName}
        placeholder="Casa, Transporte..."
        error={error}
        editable={!mutation.isPending}
        autoFocus
      />
    </FormModal>
  );
}
