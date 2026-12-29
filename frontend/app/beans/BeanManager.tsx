// Coffee bean inventory management (ticket #142).
//
// End-to-end bean management: list active beans, add a bean, edit a bean,
// soft-delete a bean, show freshness and remaining grams, and view per-bean
// usage history. All data flows through the typed client
// (`coffeeBrewerClient`), which is injected so tests can supply a fake with no
// network.
'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  List,
  ListItem,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

import { BarcodeScanner } from '@/app/shared/BarcodeScanner';
import { coffeeBrewerClient } from '@/lib/trpc/client';
import { latestBag, lookupProduct, normalizeBarcode } from '@/lib/beans/barcode';
import type { ActiveBean, BeanUsageRecord, CoffeeBean } from '@/lib/api/types';
import { brewAgainHref, brewsLeftLabel, describeAmounts } from '@/lib/brew/recipe';
import { methodLabel } from '@/lib/sessions/history';
import {
  beanToForm,
  emptyBeanForm,
  formFromScan,
  formatRemaining,
  formatUsageDate,
  formatUsageRating,
  formToRequest,
  isFresh,
  validateBeanForm,
  type BeanFormState,
} from '@/lib/beans/inventory';

/** The subset of the typed client this component needs. */
export type BeanClient = typeof coffeeBrewerClient.beans;

/** Props for {@link BeanManager}. */
export interface BeanManagerProps {
  /** Injected bean client; defaults to the real typed client. */
  client?: BeanClient;
  /** Injected product catalogue; defaults to Open Food Facts. */
  lookup?: typeof lookupProduct;
  /** Injected clock; defaults to the real current time. */
  now?: () => Date;
}

/** Props for {@link BeanListItem}. */
interface BeanListItemProps {
  /** The bean this row represents. */
  bean: ActiveBean;
  /** Clock accessor used to compute freshness. */
  now: () => Date;
  /** Starts editing the given bean. */
  onEdit: (bean: CoffeeBean) => void;
  /** Opens the usage history for the given bean. */
  onViewUsage: (bean: CoffeeBean) => void;
  /** Deletes the given bean. */
  onDelete: (bean: CoffeeBean) => void;
}

/** A bean with what is left, how it was last brewed, and a way to brew it. */
const BeanListItem: React.FC<BeanListItemProps> = ({ bean, now, onEdit, onViewUsage, onDelete }) => {
  // Unknown without a roast date, and then not guessed at.
  const fresh = bean.roastDate !== null && isFresh(bean.roastDate, now());
  return (
    <ListItem disableGutters>
      <Paper component="article" aria-label={bean.name} sx={{ p: 2, width: '100%' }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="h6" component="h2">
            {bean.name}
          </Typography>
          {bean.roastDate !== null && <Chip size="small" label={fresh ? 'Fresh' : 'Aged'} color={fresh ? 'success' : 'default'} />}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {[bean.origin, bean.preGround && 'Pre-ground', formatRemaining(bean.remainingGrams), brewsLeftLabel(bean)].filter(Boolean).join(' • ')}
        </Typography>
        {bean.lastBrew && (
          <Typography variant="body2" sx={{ mt: 1 }}>
            Last: {methodLabel(bean.lastBrew.brewingMethod)} · {describeAmounts(bean.lastBrew)}
            {bean.lastBrew.rating !== null && ` · rated ${bean.lastBrew.rating.toFixed(1)}`}
          </Typography>
        )}
        <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ mt: 1.5 }}>
          <Button
            variant="contained"
            href={bean.lastBrew ? brewAgainHref(bean.lastBrew) : `/brew?beanId=${bean.id}`}
            sx={{ minHeight: 48 }}
          >
            Brew this
          </Button>
          <Button onClick={() => onViewUsage(bean)}>History</Button>
          <Button onClick={() => onEdit(bean)}>Edit</Button>
          <Button color="error" onClick={() => onDelete(bean)}>
            Delete
          </Button>
        </Stack>
      </Paper>
    </ListItem>
  );
};

/** Props for {@link BeanList}. */
interface BeanListProps {
  /** Whether the bean list is still loading. */
  loading: boolean;
  /** The active beans to display. */
  beans: ActiveBean[];
  /** Clock accessor used to compute freshness. */
  now: () => Date;
  /** Starts editing the given bean. */
  onEdit: (bean: CoffeeBean) => void;
  /** Opens the usage history for the given bean. */
  onViewUsage: (bean: CoffeeBean) => void;
  /** Deletes the given bean. */
  onDelete: (bean: CoffeeBean) => void;
  /** Opens the add-bean dialog from the empty state. */
  onAdd: () => void;
}

/**
 * The active-bean list: a spinner while loading, an empty-state hint, or one
 * {@link BeanListItem} per bean.
 */
const BeanList: React.FC<BeanListProps> = ({
  loading,
  beans,
  now,
  onEdit,
  onViewUsage,
  onDelete,
  onAdd,
}) => {
  if (loading) {
    return (
      <Box display="flex" justifyContent="center" sx={{ py: 4 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (beans.length === 0) {
    return (
      <Stack spacing={2} alignItems="flex-start">
        <Alert severity="info">No beans yet. Add your first bag.</Alert>
        <Button aria-label="Add bean from empty state" variant="contained" onClick={onAdd}>
          Add Bean
        </Button>
      </Stack>
    );
  }
  return (
    <List>
      {beans.map(bean => (
        <BeanListItem
          key={bean.id}
          bean={bean}
          now={now}
          onEdit={onEdit}
          onViewUsage={onViewUsage}
          onDelete={onDelete}
        />
      ))}
    </List>
  );
};

/** Props for {@link BeanEditorDialog}. */
interface BeanEditorDialogProps {
  /** Whether the dialog is open. */
  open: boolean;
  /** Whether an existing bean is being edited (vs. adding a new one). */
  editingId: string | null;
  /** The current editable form state. */
  form: BeanFormState;
  /** A validation/save error to surface, if any. */
  formError: string | null;
  /** A successful continuous-entry save message, if any. */
  formSuccess: string | null;
  /** Where the details of a scanned bag came from, if one was scanned. */
  scanNote: string | null;
  /** Whether successful creates should leave the dialog open. */
  addMany: boolean;
  /** Updates a single form field. */
  updateField: <K extends keyof BeanFormState>(field: K, value: BeanFormState[K]) => void;
  /** Toggles continuous bean entry. */
  onAddManyChange: (checked: boolean) => void;
  /** Closes the dialog without saving. */
  onClose: () => void;
  /** Submits the add/edit form. */
  onSubmit: () => void;
}

/** The add/edit bean dialog with all the bean input fields. */
const BeanEditorDialog: React.FC<BeanEditorDialogProps> = ({
  open,
  editingId,
  form,
  formError,
  formSuccess,
  scanNote,
  addMany,
  updateField,
  onAddManyChange,
  onClose,
  onSubmit,
}) => (
  <Dialog open={open} onClose={onClose}>
    <DialogTitle>{editingId === null ? 'Add Bean' : 'Edit Bean'}</DialogTitle>
    <DialogContent>
      <Stack spacing={2} sx={{ mt: 1 }}>
        {formError !== null && (
          <Alert severity="error" role="alert">
            {formError}
          </Alert>
        )}
        {formSuccess !== null && (
          <Alert severity="success" role="status">
            {formSuccess}
          </Alert>
        )}
        {scanNote !== null && <Alert severity="info">{scanNote}</Alert>}
        <TextField
          label="Name"
          value={form.name}
          onChange={e => updateField('name', e.target.value)}
        />
        <TextField
          label="Origin"
          value={form.origin}
          onChange={e => updateField('origin', e.target.value)}
        />
        <TextField
          label="Roast date"
          helperText="Leave empty if the bag only shows a best-before date."
          type="date"
          InputLabelProps={{ shrink: true }}
          value={form.roastDate}
          onChange={e => updateField('roastDate', e.target.value)}
        />
        <TextField
          label="Purchase date"
          type="date"
          InputLabelProps={{ shrink: true }}
          value={form.purchaseDate}
          onChange={e => updateField('purchaseDate', e.target.value)}
        />
        <TextField
          label="Remaining grams"
          value={form.remainingGrams}
          onChange={e => updateField('remainingGrams', e.target.value)}
        />
        <FormControlLabel
          control={
            <Checkbox checked={form.preGround} onChange={e => updateField('preGround', e.target.checked)} />
          }
          label="Pre-ground coffee (no grinder needed)"
        />
        <TextField
          label="Variety"
          value={form.variety}
          onChange={e => updateField('variety', e.target.value)}
        />
        <TextField
          label="Processing method"
          value={form.processingMethod}
          onChange={e => updateField('processingMethod', e.target.value)}
        />
        <TextField
          label="Barcode"
          value={form.barcode}
          inputProps={{ inputMode: 'numeric' }}
          onChange={e => updateField('barcode', e.target.value)}
        />
        {editingId === null && (
          <FormControlLabel
            control={
              <Checkbox
                checked={addMany}
                onChange={event => onAddManyChange(event.target.checked)}
              />
            }
            label="Add many beans"
          />
        )}
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="contained" onClick={onSubmit}>
        Save
      </Button>
    </DialogActions>
  </Dialog>
);

/** Props for {@link UsageDialog}. */
interface UsageDialogProps {
  /** The usage records to show, or null when the dialog is closed. */
  usage: BeanUsageRecord[] | null;
  /** The name of the bean whose usage is shown. */
  beanName: string;
  /** Closes the dialog. */
  onClose: () => void;
}

/** The list of usage records, or an empty-state hint when there are none. */
const UsageList: React.FC<{ usage: BeanUsageRecord[] }> = ({ usage }) => {
  if (usage.length === 0) {
    return <Alert severity="info">No brewing sessions yet.</Alert>;
  }
  return (
    <List>
      {usage.map(record => (
        <ListItem key={record.sessionId} divider>
          <ListItemText
            primary={`${formatUsageDate(record)} • ${record.gramsUsed}g • ${record.brewingMethod}`}
            secondary={`Grinder: ${record.grinderUsed} • Rating: ${formatUsageRating(record.rating)}`}
          />
        </ListItem>
      ))}
    </List>
  );
};

/** The per-bean usage-history dialog listing each brewing session. */
const UsageDialog: React.FC<UsageDialogProps> = ({ usage, beanName, onClose }) => (
  <Dialog open={usage !== null} onClose={onClose}>
    <DialogTitle>{`Usage history: ${beanName}`}</DialogTitle>
    <DialogContent>
      <UsageList usage={usage ?? []} />
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>Close</Button>
    </DialogActions>
  </Dialog>
);

/**
 * Coffee bean inventory management: list active beans, add/edit/soft-delete a
 * bean, show freshness and remaining grams, and view per-bean usage history.
 * All data flows through the injected typed client (`coffeeBrewerClient`).
 */
export function BeanManager({
  client = coffeeBrewerClient.beans,
  lookup = lookupProduct,
  now = () => new Date(),
}: BeanManagerProps) {
  const [beans, setBeans] = useState<ActiveBean[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editor dialog state. `editingId` null means "adding a new bean".
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<BeanFormState>(emptyBeanForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [addMany, setAddMany] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);

  // Usage-history dialog state.
  const [usage, setUsage] = useState<BeanUsageRecord[] | null>(null);
  const [usageBeanName, setUsageBeanName] = useState('');

  /** Refresh active beans and surface API errors. */
  const loadBeans = useCallback(async () => {
    setLoading(true);
    const response = await client.getActive();
    if (response.error) {
      setError(response.error);
      setBeans([]);
    } else {
      setError(null);
      setBeans(response.data ?? []);
    }
    setLoading(false);
  }, [client]);

  useEffect(() => {
    loadBeans();
  }, [loadBeans]);

  /** Open an empty editor for a new bean. */
  const openAdd = () => {
    setEditingId(null);
    setForm(emptyBeanForm());
    setFormError(null);
    setFormSuccess(null);
    setAddMany(false);
    setScanNote(null);
    setEditorOpen(true);
  };

  /** Open the editor for a new bag of a scanned coffee, filled in as far as possible. */
  const openScanned = async (barcode: string) => {
    setScanning(false);
    const [bags, product] = await Promise.all([client.list({ limit: 100 }), lookup(barcode)]);
    const known = bags.data?.items ?? [];
    openAdd();
    setForm(formFromScan(barcode, known, product, now()));
    setScanNote(
      latestBag(known, barcode)
        ? 'Filled in from your last bag. Check the weight, and add the roast date if it is on the bag.'
        : product.name
          ? 'Filled in from a product catalogue. Check it and add what is missing.'
          : 'This coffee is new here. Fill it in once, and the next bag is filled in for you.'
    );
  };

  // The brew page links here with a barcode it did not recognise.
  const linked = useRef(false);
  useEffect(() => {
    const barcode = normalizeBarcode(new URLSearchParams(window.location.search).get('barcode') ?? '');
    if (barcode && !linked.current) {
      linked.current = true;
      window.history.replaceState(null, '', window.location.pathname);
      void openScanned(barcode);
    }
  });

  /** Open the editor with the selected bean. */
  const openEdit = (bean: CoffeeBean) => {
    setEditingId(bean.id);
    setForm(beanToForm(bean));
    setFormError(null);
    setFormSuccess(null);
    setAddMany(false);
    setScanNote(null);
    setEditorOpen(true);
  };

  /** Close the bean editor. */
  const closeEditor = () => {
    setEditorOpen(false);
  };

  /** Update one field in the bean editor. */
  const updateField = <K extends keyof BeanFormState>(field: K, value: BeanFormState[K]) => {
    setForm(prev => ({ ...prev, [field]: value }));
  };

  /** Validate and save the bean, then refresh inventory. */
  const submitForm = async () => {
    setFormSuccess(null);
    const validationError = validateBeanForm(form, now());
    if (validationError !== null) {
      setFormError(validationError);
      return;
    }

    const request = formToRequest(form);
    const response = await (
      editingId === null
        ? client.create(request)
        : client.update(editingId, request)
    );

    if (response.error) {
      setFormError(response.error);
      setFormSuccess(null);
      return;
    }

    if (editingId === null && addMany) {
      setForm(emptyBeanForm());
      setScanNote(null);
      setFormError(null);
      setFormSuccess('Bean added. You can add another.');
    } else {
      setEditorOpen(false);
    }
    await loadBeans();
  };

  /** Soft-delete the selected bean and refresh inventory. */
  const deleteBean = async (bean: CoffeeBean) => {
    const response = await client.delete(bean.id);
    if (response.error) {
      setError(response.error);
      return;
    }
    await loadBeans();
  };

  /** Load and display the selected bean’s usage history. */
  const viewUsage = async (bean: CoffeeBean) => {
    const response = await client.getUsage(bean.id);
    if (response.error) {
      setError(response.error);
      return;
    }
    setUsageBeanName(bean.name);
    setUsage(response.data ?? []);
  };

  /** Close the usage history dialog. */
  const closeUsage = () => {
    setUsage(null);
  };

  return (
    <Box sx={{ py: 3 }}>
      <Stack
        direction="row"
        justifyContent="space-between"
        alignItems="center"
        sx={{ mb: 3 }}
      >
        <Typography variant="h4" component="h1" color="primary" fontWeight={600}>
          Beans
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" onClick={() => setScanning(true)}>
            Scan bag
          </Button>
          <Button variant="contained" onClick={openAdd}>
            Add Bean
          </Button>
        </Stack>
      </Stack>

      {scanning && <BarcodeScanner onClose={() => setScanning(false)} onScan={(barcode) => void openScanned(barcode)} />}

      {error !== null && (
        <Alert severity="error" sx={{ mb: 2 }} role="alert">
          {error}
        </Alert>
      )}

      <BeanList
        loading={loading}
        beans={beans}
        now={now}
        onEdit={openEdit}
        onViewUsage={viewUsage}
        onDelete={deleteBean}
        onAdd={openAdd}
      />

      <BeanEditorDialog
        open={editorOpen}
        editingId={editingId}
        form={form}
        formError={formError}
        formSuccess={formSuccess}
        scanNote={scanNote}
        addMany={addMany}
        updateField={updateField}
        onAddManyChange={setAddMany}
        onClose={closeEditor}
        onSubmit={submitForm}
      />

      <UsageDialog usage={usage} beanName={usageBeanName} onClose={closeUsage} />
    </Box>
  );
}
